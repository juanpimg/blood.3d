// C ABI wrapper around Basis Universal's KTX2 transcoder (ETC1S + UASTC).
//
// aux selects the GPU format: 0 RGBA8, 1 ASTC 4x4, 2 BC7, 3 ETC2 EAC RGBA.
// Output: [u32 total_len][u32 format, u32 width, u32 height, u32 levels,
//          u32 reserved][u32 level_size * levels][level bytes...], one 2D
//          texture layer 0 face 0, all mip levels in order.
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <vector>

#include "basisu_transcoder.h"

extern "C" {

uint8_t* c3d_alloc(uint32_t n) { return static_cast<uint8_t*>(malloc(n ? n : 1)); }
void c3d_free(void* p) { free(p); }

uint8_t* c3d_decode(uint32_t op, const uint8_t* in, uint32_t len, uint32_t aux) {
  (void)op;
  if (!in || len < 80) return nullptr;
  static bool inited = false;
  if (!inited) {
    basist::basisu_transcoder_init();
    inited = true;
  }
  basist::ktx2_transcoder tr;
  if (!tr.init(in, len)) return nullptr;
  if (tr.get_faces() != 1 || tr.get_layers() > 1) return nullptr;
  const uint32_t w = tr.get_width();
  const uint32_t h = tr.get_height();
  const uint32_t levels = tr.get_levels();
  if (w == 0 || h == 0 || levels == 0 || levels > 16) return nullptr;
  if (aux > 3u) return nullptr;
  if (!tr.start_transcoding()) return nullptr;

  basist::transcoder_texture_format fmt = basist::transcoder_texture_format::cTFRGBA32;
  const bool raw = aux == 0u;
  if (aux == 1u) fmt = basist::transcoder_texture_format::cTFASTC_4x4_RGBA;
  else if (aux == 2u) fmt = basist::transcoder_texture_format::cTFBC7_RGBA;
  else if (aux == 3u) fmt = basist::transcoder_texture_format::cTFETC2_RGBA;

  std::vector<uint32_t> sizes(levels);
  uint64_t total = 20u + uint64_t(levels) * 4u;
  for (uint32_t l = 0; l < levels; ++l) {
    const uint32_t lw = w >> l ? w >> l : 1u;
    const uint32_t lh = h >> l ? h >> l : 1u;
    uint64_t sz;
    if (raw) sz = uint64_t(lw) * lh * 4u;
    else sz = uint64_t((lw + 3u) / 4u) * ((lh + 3u) / 4u) * 16u;
    if (sz > 0x3FFFFFFFu) return nullptr;
    sizes[l] = static_cast<uint32_t>(sz);
    total += sz;
  }
  if (total > 0x7FFFFFFFu) return nullptr;
  uint8_t* out = static_cast<uint8_t*>(malloc(4u + static_cast<uint32_t>(total)));
  if (!out) return nullptr;
  *reinterpret_cast<uint32_t*>(out) = static_cast<uint32_t>(total);
  uint32_t* hdr = reinterpret_cast<uint32_t*>(out + 4u);
  hdr[0] = aux;
  hdr[1] = w;
  hdr[2] = h;
  hdr[3] = levels;
  hdr[4] = 0u;
  for (uint32_t l = 0; l < levels; ++l) hdr[5u + l] = sizes[l];
  uint8_t* dst = out + 4u + 20u + levels * 4u;
  for (uint32_t l = 0; l < levels; ++l) {
    const uint32_t lw = w >> l ? w >> l : 1u;
    const uint32_t lh = h >> l ? h >> l : 1u;
    const uint32_t buf_size = raw ? lw * lh : ((lw + 3u) / 4u) * ((lh + 3u) / 4u);
    if (!tr.transcode_image_level(l, 0, 0, dst, buf_size, fmt, 0u, 0u, 0u)) {
      free(out);
      return nullptr;
    }
    dst += sizes[l];
  }
  return out;
}

}  // extern "C"
