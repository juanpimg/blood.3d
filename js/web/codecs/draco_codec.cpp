// C ABI wrapper around Google Draco 1.5.9 for the on-demand web codec module.
// Input: a GLB (or any GLB-like container) with KHR_draco_mesh_compression.
// Output payload: [u32 nprims] then for each primitive in flat order:
//   u32 has; when has==1: u32 nverts, u32 nindices, u32 flags, u32 reserved,
//   positions f32x3, optional normals f32x3, optional uvs f32x2, optional
//   joints u16x4 + weights f32x4, indices u32.
// Corrupt/truncated inputs return nullptr (never trap or read out of bounds).
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <utility>
#include <vector>

#include "draco/compression/decode.h"
#include "draco/core/decoder_buffer.h"
#include "draco/mesh/mesh.h"

namespace {

struct JVal {
  enum Type { NUL, BOOL, NUM, STR, ARR, OBJ } type = NUL;
  double num = 0;
  std::string str;
  std::vector<JVal> arr;
  std::vector<std::pair<std::string, JVal>> obj;

  const JVal* get(const char* key) const {
    if (type != OBJ) return nullptr;
    for (const auto& kv : obj) {
      if (kv.first == key) return &kv.second;
    }
    return nullptr;
  }
  bool as_u32(uint32_t* out) const {
    if (type != NUM || num < 0 || num > 4294967295.0) return false;
    const double f = static_cast<double>(static_cast<uint32_t>(num));
    if (f != num) return false;
    *out = static_cast<uint32_t>(num);
    return true;
  }
};

struct JParser {
  const uint8_t* b;
  size_t n;
  size_t i = 0;
  int depth = 0;

  void ws() {
    while (i < n) {
      const uint8_t c = b[i];
      if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++;
      else break;
    }
  }
  bool lit(const char* s) {
    const size_t l = strlen(s);
    if (i + l > n || memcmp(b + i, s, l) != 0) return false;
    i += l;
    return true;
  }
  bool string(std::string* out) {
    if (i >= n || b[i] != '"') return false;
    i++;
    out->clear();
    while (i < n) {
      const uint8_t c = b[i++];
      if (c == '"') return true;
      if (c < 0x20) return false;
      if (c == '\\') {
        if (i >= n) return false;
        const uint8_t e = b[i++];
        if (e == '"' || e == '\\' || e == '/') out->push_back(static_cast<char>(e));
        else if (e == 'b') out->push_back('\b');
        else if (e == 'f') out->push_back('\f');
        else if (e == 'n') out->push_back('\n');
        else if (e == 'r') out->push_back('\r');
        else if (e == 't') out->push_back('\t');
        else if (e == 'u') {
          if (i + 4 > n) return false;
          unsigned cp = 0;
          for (int k = 0; k < 4; ++k) {
            const uint8_t h = b[i++];
            cp <<= 4;
            if (h >= '0' && h <= '9') cp |= h - '0';
            else if (h >= 'a' && h <= 'f') cp |= h - 'a' + 10;
            else if (h >= 'A' && h <= 'F') cp |= h - 'A' + 10;
            else return false;
          }
          if (cp < 0x80) out->push_back(static_cast<char>(cp));
          else out->push_back('?');
        } else {
          return false;
        }
      } else {
        out->push_back(static_cast<char>(c));
      }
    }
    return false;
  }
  bool value(JVal* out) {
    if (++depth > 64) return false;
    ws();
    if (i >= n) return false;
    const uint8_t c = b[i];
    bool ok = false;
    if (c == '{') {
      i++;
      out->type = JVal::OBJ;
      ws();
      if (i < n && b[i] == '}') { i++; ok = true; }
      else {
        while (i < n) {
          std::string key;
          ws();
          if (!string(&key)) break;
          ws();
          if (i >= n || b[i] != ':') break;
          i++;
          JVal v;
          if (!value(&v)) break;
          out->obj.emplace_back(std::move(key), std::move(v));
          ws();
          if (i < n && b[i] == ',') { i++; continue; }
          if (i < n && b[i] == '}') { i++; ok = true; }
          break;
        }
      }
    } else if (c == '[') {
      i++;
      out->type = JVal::ARR;
      ws();
      if (i < n && b[i] == ']') { i++; ok = true; }
      else {
        while (i < n) {
          JVal v;
          if (!value(&v)) break;
          out->arr.push_back(std::move(v));
          ws();
          if (i < n && b[i] == ',') { i++; continue; }
          if (i < n && b[i] == ']') { i++; ok = true; }
          break;
        }
      }
    } else if (c == '"') {
      out->type = JVal::STR;
      ok = string(&out->str);
    } else if (c == 't') {
      out->type = JVal::BOOL;
      ok = lit("true");
    } else if (c == 'f') {
      out->type = JVal::BOOL;
      ok = lit("false");
    } else if (c == 'n') {
      out->type = JVal::NUL;
      ok = lit("null");
    } else if (c == '-' || (c >= '0' && c <= '9')) {
      out->type = JVal::NUM;
      // Copy the number alone: copying the rest of the document for every
      // number made parsing quadratic in the JSON size.
      size_t stop = i + 1;
      while (stop < n && b[stop] && strchr("+-.eE0123456789", b[stop])) stop++;
      char* end = nullptr;
      const std::string tmp(reinterpret_cast<const char*>(b + i), stop - i);
      out->num = strtod(tmp.c_str(), &end);
      if (!end || end == tmp.c_str()) ok = false;
      else { i += static_cast<size_t>(end - tmp.c_str()); ok = true; }
    }
    depth--;
    return ok;
  }
};

struct Glb {
  const uint8_t* json = nullptr;
  uint32_t json_len = 0;
  const uint8_t* bin = nullptr;
  uint32_t bin_len = 0;
};

uint32_t rd32(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}

bool parse_glb(const uint8_t* data, uint32_t len, Glb* out) {
  if (!data || len < 20 || memcmp(data, "glTF", 4) != 0 || rd32(data + 4) != 2) return false;
  if (rd32(data + 8) != len) return false;
  size_t at = 12;
  while (at + 8 <= len) {
    const uint32_t clen = rd32(data + at);
    const uint32_t ctype = rd32(data + at + 4);
    const size_t start = at + 8;
    if (clen > len - start) return false;
    if (ctype == 0x4E4F534Au && !out->json) {
      out->json = data + start;
      out->json_len = clen;
    } else if (ctype == 0x004E4942u && !out->bin) {
      out->bin = data + start;
      out->bin_len = clen;
    }
    at = start + clen;
  }
  return out->json != nullptr && (at == len);
}

void put_u32(std::vector<uint8_t>& o, uint32_t v) {
  uint8_t b[4] = {uint8_t(v), uint8_t(v >> 8), uint8_t(v >> 16), uint8_t(v >> 24)};
  o.insert(o.end(), b, b + 4);
}
void patch_u32(std::vector<uint8_t>& o, size_t at, uint32_t v) {
  o[at] = uint8_t(v); o[at + 1] = uint8_t(v >> 8);
  o[at + 2] = uint8_t(v >> 16); o[at + 3] = uint8_t(v >> 24);
}
void put_bytes(std::vector<uint8_t>& o, const void* p, size_t n) {
  const uint8_t* b = static_cast<const uint8_t*>(p);
  o.insert(o.end(), b, b + n);
}

uint32_t id_of(const JVal* attrs, const char* name) {
  if (!attrs || attrs->type != JVal::OBJ) return 0xFFFFFFFFu;
  const JVal* v = attrs->get(name);
  uint32_t id = 0;
  if (!v || !v->as_u32(&id)) return 0xFFFFFFFFu;
  return id;
}

bool decode_primitive(const uint8_t* data, uint32_t dlen, uint32_t ids[5],
                      std::vector<uint8_t>& out) {
  draco::DecoderBuffer buffer;
  buffer.Init(reinterpret_cast<const char*>(data), dlen);
  auto type = draco::Decoder::GetEncodedGeometryType(&buffer);
  if (!type.ok() || type.value() != draco::TRIANGULAR_MESH) return false;
  draco::Decoder decoder;
  auto mesh_res = decoder.DecodeMeshFromBuffer(&buffer);
  if (!mesh_res.ok()) return false;
  std::unique_ptr<draco::Mesh> mesh = std::move(mesh_res).value();
  if (!mesh) return false;
  const uint32_t nverts = mesh->num_points();
  const uint32_t nfaces = mesh->num_faces();
  if (nverts == 0 || nfaces == 0 || nverts > (1u << 28) || nfaces > (1u << 28)) return false;
  const uint32_t nidx = nfaces * 3u;

  const draco::PointAttribute* pos = mesh->GetAttributeByUniqueId(ids[0]);
  if (!pos || pos->num_components() < 3) return false;
  const draco::PointAttribute* nrm = ids[1] == 0xFFFFFFFFu ? nullptr : mesh->GetAttributeByUniqueId(ids[1]);
  const draco::PointAttribute* uv = ids[2] == 0xFFFFFFFFu ? nullptr : mesh->GetAttributeByUniqueId(ids[2]);
  const draco::PointAttribute* jnt = ids[3] == 0xFFFFFFFFu ? nullptr : mesh->GetAttributeByUniqueId(ids[3]);
  const draco::PointAttribute* wgt = ids[4] == 0xFFFFFFFFu ? nullptr : mesh->GetAttributeByUniqueId(ids[4]);
  if (ids[1] != 0xFFFFFFFFu && (!nrm || nrm->num_components() < 3)) return false;
  if (ids[2] != 0xFFFFFFFFu && (!uv || uv->num_components() < 2)) return false;
  if ((ids[3] == 0xFFFFFFFFu) != (ids[4] == 0xFFFFFFFFu)) return false;
  if (jnt && (!jnt || jnt->num_components() < 4 || !wgt || wgt->num_components() < 4)) return false;

  const uint32_t flags = (nrm ? 1u : 0u) | (uv ? 2u : 0u) | (jnt ? 4u : 0u);
  const size_t hdr_at = out.size();
  put_u32(out, 1u);
  const size_t info_at = out.size();
  put_u32(out, nverts);
  put_u32(out, nidx);
  put_u32(out, flags);
  put_u32(out, 0u);

  float tmpf[4];
  uint16_t tmpj[4];
  for (uint32_t i = 0; i < nverts; ++i) {
    const draco::AttributeValueIndex avi = pos->mapped_index(draco::PointIndex(i));
    if (!pos->ConvertValue<float>(avi, 3, tmpf)) return false;
    put_bytes(out, tmpf, 12u);
  }
  if (nrm) {
    for (uint32_t i = 0; i < nverts; ++i) {
      const draco::AttributeValueIndex avi = nrm->mapped_index(draco::PointIndex(i));
      if (!nrm->ConvertValue<float>(avi, 3, tmpf)) return false;
      put_bytes(out, tmpf, 12u);
    }
  }
  if (uv) {
    for (uint32_t i = 0; i < nverts; ++i) {
      const draco::AttributeValueIndex avi = uv->mapped_index(draco::PointIndex(i));
      if (!uv->ConvertValue<float>(avi, 2, tmpf)) return false;
      put_bytes(out, tmpf, 8u);
    }
  }
  if (jnt) {
    for (uint32_t i = 0; i < nverts; ++i) {
      const draco::AttributeValueIndex avi = jnt->mapped_index(draco::PointIndex(i));
      if (!jnt->ConvertValue<uint16_t>(avi, 4, tmpj)) return false;
      put_bytes(out, tmpj, 8u);
    }
    for (uint32_t i = 0; i < nverts; ++i) {
      const draco::AttributeValueIndex avi = wgt->mapped_index(draco::PointIndex(i));
      if (!wgt->ConvertValue<float>(avi, 4, tmpf)) return false;
      put_bytes(out, tmpf, 16u);
    }
  }
  for (uint32_t f = 0; f < nfaces; ++f) {
    const draco::Mesh::Face& face = mesh->face(draco::FaceIndex(f));
    for (int c = 0; c < 3; ++c) {
      const uint32_t v = face[c].value();
      if (v >= nverts) return false;
      put_u32(out, v);
    }
  }
  (void)hdr_at; (void)info_at;
  return true;
}

}  // namespace

extern "C" {

uint8_t* c3d_alloc(uint32_t n) { return static_cast<uint8_t*>(malloc(n ? n : 1)); }
void c3d_free(void* p) { free(p); }

uint8_t* c3d_decode(uint32_t op, const uint8_t* in, uint32_t len, uint32_t aux) {
  (void)op; (void)aux;
  if (!in || len < 20) return nullptr;
  Glb glb;
  if (!parse_glb(in, len, &glb)) return nullptr;
  JParser p{glb.json, glb.json_len, 0, 0};
  JVal root;
  if (!p.value(&root) || root.type != JVal::OBJ) return nullptr;
  p.ws();
  if (p.i != p.n) return nullptr;
  const JVal* meshes = root.get("meshes");
  const JVal* views = root.get("bufferViews");
  if (!meshes || meshes->type != JVal::ARR || !views || views->type != JVal::ARR) return nullptr;

  std::vector<uint8_t> out;
  size_t prim_count = 0;
  put_u32(out, 0u);  // patched below
  for (const JVal& mesh : meshes->arr) {
    if (mesh.type != JVal::OBJ) return nullptr;
    const JVal* prims = mesh.get("primitives");
    if (!prims || prims->type != JVal::ARR) return nullptr;
    for (const JVal& prim : prims->arr) {
      prim_count++;
      if (prim.type != JVal::OBJ) return nullptr;
      const JVal* exts = prim.get("extensions");
      const JVal* draco = exts && exts->type == JVal::OBJ ? exts->get("KHR_draco_mesh_compression") : nullptr;
      if (!draco) {
        put_u32(out, 0u);
        continue;
      }
      if (draco->type != JVal::OBJ) return nullptr;
      const JVal* bv = draco->get("bufferView");
      uint32_t vi = 0;
      if (!bv || !bv->as_u32(&vi) || vi >= views->arr.size()) return nullptr;
      const JVal& view = views->arr[vi];
      if (view.type != JVal::OBJ) return nullptr;
      uint32_t off = 0, blen = 0;
      const JVal* joff = view.get("byteOffset");
      if (joff) { if (!joff->as_u32(&off)) return nullptr; }
      const JVal* jlen = view.get("byteLength");
      if (!jlen || !jlen->as_u32(&blen)) return nullptr;
      if (!glb.bin || off > glb.bin_len || blen > glb.bin_len - off || blen == 0) return nullptr;
      const JVal* attrs = draco->get("attributes");
      uint32_t ids[5] = {
        id_of(attrs, "POSITION"), id_of(attrs, "NORMAL"),
        id_of(attrs, "TEXCOORD_0"), id_of(attrs, "JOINTS_0"),
        id_of(attrs, "WEIGHTS_0"),
      };
      if (ids[0] == 0xFFFFFFFFu) return nullptr;
      if (!decode_primitive(glb.bin + off, blen, ids, out)) return nullptr;
      if (out.size() > 0x60000000u) return nullptr;
    }
  }
  if (prim_count > 0xFFFFFFFFu) return nullptr;
  patch_u32(out, 0u, static_cast<uint32_t>(prim_count));
  if (out.size() > 0x7FFFFFFFu) return nullptr;
  uint8_t* res = static_cast<uint8_t*>(malloc(4u + out.size()));
  if (!res) return nullptr;
  *reinterpret_cast<uint32_t*>(res) = static_cast<uint32_t>(out.size());
  memcpy(res + 4u, out.data(), out.size());
  return res;
}

}  // extern "C"
