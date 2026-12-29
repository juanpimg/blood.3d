// GENERATED from pkg/cherry3d/host.web/gl/pbr.blood and
// pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood -- DO NOT EDIT.
// Regenerate: python3 tools/mcp/cherry3d_mcp.py --emit-shaders
// Verify:     python3 tools/mcp/cherry3d_mcp.py --check-shaders
// Single source of truth: the Blood `pub const ...: str` literals below;
// /shaders/* serves the exact same bytes. Static pages that do not use the
// MCP server import this generated module instead of inline shader copies.

export const GLSL_PBR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 7) in vec2 uv;
layout(location = 6) in vec4 tangent;
layout(location = 9) in uvec4 joints;
layout(location = 10) in vec4 weights;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
uniform mat4 model;
uniform mat4 light_view_proj[4];
uniform mat4 bones[64];
uniform float morph_weights[8];
uniform int pbr_flags;
uniform int morph_tex_width;
uniform sampler2D morph_tex;
out vec3 v_world_pos;
out vec3 v_normal;
out vec4 v_tangent;
out vec2 v_uv;
out vec4 v_light_pos[4];
void main() {
    mat4 m = (pbr_flags & 1) != 0 ? mat4(m_col0, m_col1, m_col2, m_col3) : model;
    vec3 p = position;
    vec3 n = normal;
    if ((pbr_flags & 2) != 0) {
        mat4 sk = bones[joints.x] * weights.x + bones[joints.y] * weights.y
                + bones[joints.z] * weights.z + bones[joints.w] * weights.w;
        m = m * sk;
    }
    if ((pbr_flags & 4) != 0) {
        int w = max(morph_tex_width, 1);
        for (int k = 0; k < 8; k++) {
            float mw = morph_weights[k];
            if (mw == 0.0) continue;
            ivec2 tc = ivec2(gl_VertexID % w, gl_VertexID / w + k * 4096);
            vec4 d = texelFetch(morph_tex, tc, 0);
            p += d.xyz * mw;
            n += vec3(d.w) * mw;
        }
    }
    vec4 world = m * vec4(p, 1.0);
    v_world_pos = world.xyz;
    v_normal = mat3(m) * n;
    v_tangent = vec4(mat3(m) * tangent.xyz, tangent.w);
    v_uv = uv;
    for (int c = 0; c < 4; c++) v_light_pos[c] = light_view_proj[c] * world;
    gl_Position = view_proj * world;
}
`;

export const GLSL_SHADOW_FS = `#version 300 es
precision highp float;
out vec4 out_color;
void main() { out_color = vec4(1.0); }
`;

export const GLSL_PBR_FS = `#version 300 es
precision highp float;
in vec3 v_world_pos;
in vec3 v_normal;
in vec4 v_tangent;
in vec2 v_uv;
in vec4 v_light_pos[4];
layout(std140) uniform LightBlock {
    vec4 light_dir_range[16];
    vec4 light_pos_type[16];
    vec4 light_color_cone[16];
    vec4 light_extra[16];
    vec4 globals;
};
uniform mat4 view_proj;
uniform vec3 camera_pos;
uniform vec4 pbr_base_factor;
uniform vec4 pbr_emissive;
uniform vec4 pbr_params;
uniform vec4 uv_params;
uniform vec4 shadow_params;
uniform vec4 cascade_splits;
uniform vec4 pbr_physical;
uniform vec4 pbr_physical2;
uniform vec3 pbr_sheen_color;
uniform vec3 pbr_attenuation_color;
uniform float pbr_attenuation_distance;
uniform vec3 pbr_model_scale;
uniform vec2 transmission_size;
uniform int map_mask;
uniform sampler2D base_map;
uniform sampler2D normal_map;
uniform sampler2D orm_map;
uniform sampler2D emissive_map;
uniform sampler2D ao_map;
uniform sampler2D alpha_map;
uniform sampler2D shadow_maps[4];
uniform sampler2D transmission_sampler;
uniform samplerCube ibl_cube;
uniform sampler2D brdf_lut;
uniform vec3 sh_coeffs[9];
uniform float ibl_intensity;
out vec4 out_color;
const float PI = 3.14159265359;
const float RECIPROCAL_PI = 0.31830988618;

float pow2(float x) { return x * x; }
float pow4(float x) { float x2 = x * x; return x2 * x2; }
float max3(vec3 v) { return max(max(v.x, v.y), v.z); }
float average3(vec3 v) { return (v.x + v.y + v.z) / 3.0; }
float roughnessToMip(float r) { r = clamp(r, 0.0, 1.0); return 5.0 * r * (2.0 - r); }

float ndf_ggx(float alpha, float ndh) {
    float a2 = alpha * alpha;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return RECIPROCAL_PI * a2 / max(denom * denom, 1e-8);
}
float geom_smith(float alpha, float ndv, float ndl) {
    float a2 = alpha * alpha;
    float gv = ndl * sqrt(a2 + (1.0 - a2) * ndv * ndv);
    float gl = ndv * sqrt(a2 + (1.0 - a2) * ndl * ndl);
    return 0.5 / max(gv + gl, 1e-6);
}
vec3 fresnel(float c, vec3 f0, float f90) {
    float fres = exp2((-5.55473 * c - 6.98316) * c);
    return f0 * (1.0 - fres) + vec3(f90 * fres);
}
vec3 aces(vec3 x) {
    const mat3 ACESInputMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777));
    const mat3 ACESOutputMat = mat3(
        vec3( 1.60475, -0.10208, -0.00327),
        vec3(-0.53108,  1.10813, -0.07276),
        vec3(-0.07367, -0.00605,  1.07602));
    x *= 1.0 / 0.6;
    x = ACESInputMat * x;
    x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
    return clamp(ACESOutputMat * x, 0.0, 1.0);
}
vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232,
               0.0, 1.0);
}
vec3 agx(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 e = vec3(
        0.842479062253094 * c.r + 0.0784335999999992 * c.g + 0.0792237451477643 * c.b,
        0.0423282422610123 * c.r + 0.878468636469772 * c.g + 0.0791661274605434 * c.b,
        0.0423756549057051 * c.r + 0.0784336 * c.g + 0.879142973793104 * c.b);
    vec3 t = agxContrast((clamp(log2(max(e, vec3(1e-10))), -12.47393, 4.026069)
                          + 12.47393) / 16.5);
    vec3 o = vec3(
         1.19687900512017 * t.r - 0.0980208811401368 * t.g - 0.0990297440797205 * t.b,
        -0.0528968517574562 * t.r + 1.15190312990417 * t.g - 0.0989611768448433 * t.b,
        -0.0529716355144438 * t.r - 0.0980434501171241 * t.g + 1.15107367264116 * t.b);
    return pow(clamp(o, 0.0, 1.0), vec3(2.2));
}
vec3 srgb(vec3 c) {
    return mix(1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, c * 12.92,
               vec3(lessThanEqual(c, vec3(0.0031308))));
}
vec3 sh9_irradiance(vec3 n) {
    vec3 r = sh_coeffs[0] * 0.282095;
    r += sh_coeffs[1] * (0.488603 * n.y);
    r += sh_coeffs[2] * (0.488603 * n.z);
    r += sh_coeffs[3] * (0.488603 * n.x);
    r += sh_coeffs[4] * (1.092548 * n.x * n.y);
    r += sh_coeffs[5] * (1.092548 * n.y * n.z);
    r += sh_coeffs[6] * (0.315392 * (3.0 * n.z * n.z - 1.0));
    r += sh_coeffs[7] * (1.092548 * n.x * n.z);
    r += sh_coeffs[8] * (0.546274 * (n.x * n.x - n.y * n.y));
    return max(r, vec3(0.0));
}
float pcf_tap(vec4 lp, float bias, float radius, sampler2D sm) {
    vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float d = p.z - bias;
    vec2 tx = radius / vec2(textureSize(sm, 0));
    float s = 0.0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++)
            s += (d <= texture(sm, p.xy + tx * vec2(float(x), float(y))).r) ? 1.0 : 0.0;
    return s / 9.0;
}
float pcss_tap(vec4 lp, float bias, sampler2D sm) {
    vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float d = p.z - bias;
    float blocker = 0.0;
    vec2 tx = 1.0 / vec2(textureSize(sm, 0));
    for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.78539816;
        blocker += texture(sm, p.xy + tx * 3.0 * vec2(cos(a), sin(a))).r;
    }
    float penumbra = clamp((blocker * 0.125 - d) * 8.0, 0.5, 4.0);
    float lit = 0.0;
    for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.78539816;
        lit += (d <= texture(sm, p.xy + tx * penumbra * vec2(cos(a), sin(a))).r) ? 1.0 : 0.0;
    }
    return lit * 0.125;
}
float cascade_shadow(vec4 lp, int idx) {
    float bias = shadow_params.x, rad = shadow_params.z;
    bool pcss = int(globals.w) == 1;
    if (idx == 0) return pcss ? pcss_tap(lp, bias, shadow_maps[0]) : pcf_tap(lp, bias, rad, shadow_maps[0]);
    if (idx == 1) return pcss ? pcss_tap(lp, bias, shadow_maps[1]) : pcf_tap(lp, bias, rad, shadow_maps[1]);
    if (idx == 2) return pcss ? pcss_tap(lp, bias, shadow_maps[2]) : pcf_tap(lp, bias, rad, shadow_maps[2]);
    return pcss ? pcss_tap(lp, bias, shadow_maps[3]) : pcf_tap(lp, bias, rad, shadow_maps[3]);
}
float IBLSheenBRDF(vec3 n, vec3 v, float rough) {
    float dotNV = clamp(dot(n, v), 0.0, 1.0);
    float r2 = rough * rough;
    float rInv = 1.0 / (rough + 0.1);
    float a = -1.9362 + 1.0678 * rough + 0.4573 * r2 - 0.8469 * rInv;
    float b = -0.6014 + 0.5538 * rough - 0.4670 * r2 - 0.1255 * rInv;
    return clamp(exp(a * dotNV + b), 0.0, 1.0);
}
vec3 EnvironmentBRDF(vec3 specColor, float f90, vec2 fab) {
    return specColor * fab.x + vec3(f90 * fab.y);
}
void computeMultiscattering(vec2 fab, vec3 specColor, float f90,
                            inout vec3 single, inout vec3 multi) {
    vec3 FssEss = specColor * fab.x + vec3(f90 * fab.y);
    float Ems = 1.0 - (fab.x + fab.y);
    vec3 Favg = specColor + (1.0 - specColor) * 0.047619;
    multi += FssEss * Favg / (1.0 - Ems * Favg) * Ems;
    single += FssEss;
}
vec3 anisotropyBRDF(vec3 l, vec3 v, vec3 n, vec3 nn, float rough, float aniso,
                    vec3 specColor, float f90) {
    float alpha = pow2(max(rough, 0.045));
    float alphaT = mix(alpha, 1.0, pow2(clamp(aniso, 0.0, 1.0)));
    vec3 t = normalize(v_tangent.xyz);
    vec3 b = normalize(cross(nn, t) * v_tangent.w);
    vec3 h = normalize(l + v);
    float ndv = max(dot(n, v), 1e-4);
    float ndl = max(dot(n, l), 0.0);
    float ndh = max(dot(n, h), 0.0);
    float a2 = alphaT * alpha;
    vec3 d = vec3(alpha * dot(t, h), alphaT * dot(b, h), a2 * ndh);
    float w2 = a2 / max(dot(d, d), 1e-8);
    float D = RECIPROCAL_PI * a2 * w2 * w2;
    vec3 lv = vec3(alphaT * dot(t, v), alpha * dot(b, v), ndv);
    vec3 ll = vec3(alphaT * dot(t, l), alpha * dot(b, l), ndl);
    float V = 0.5 / max(ndl * length(lv) + ndv * length(ll), 1e-6);
    return fresnel(max(dot(v, h), 0.0), specColor, f90) * (V * D);
}
void shade_light(int i, vec3 n, vec3 v, vec3 nn, vec3 diffuseContribution,
                 vec3 specularColor, vec3 specularColorBlended, float specularF90,
                 float rough, float clearcoat, float clearcoatRough,
                 vec3 sheenColor, float sheenRough, vec3 multiScatterComp,
                 float aniso, inout vec3 directDiffuse, inout vec3 directSpecular,
                 inout vec3 ccDirect, inout vec3 sheenDirect) {
    float typ = light_pos_type[i].w;
    vec3 l = light_dir_range[i].xyz;
    float atten = 1.0;
    if (typ > 0.5) {
        l = light_pos_type[i].xyz - v_world_pos;
        float dist = length(l);
        l /= max(dist, 1e-4);
        float range = max(light_dir_range[i].w, 1e-3);
        atten = pow(clamp(1.0 - dist / range, 0.0, 1.0), 2.0) / (1.0 + 0.05 * dist * dist);
    }
    if (typ > 1.5 && typ < 2.5)
        atten *= smoothstep(light_color_cone[i].w, light_extra[i].y, dot(-l, normalize(light_dir_range[i].xyz)));
    if (typ > 2.5) {
        float hemi = 0.5 + 0.5 * dot(n, normalize(light_dir_range[i].xyz));
        directDiffuse += diffuseContribution * light_color_cone[i].rgb * light_extra[i].x * hemi * atten;
        return;
    }
    float sh = 1.0;
    int sidx = int(light_extra[i].z);
    if (sidx >= 0 && sidx < 4) {
        vec4 lp = v_light_pos[0];
        if (sidx == 1) lp = v_light_pos[1];
        else if (sidx == 2) lp = v_light_pos[2];
        else if (sidx == 3) lp = v_light_pos[3];
        sh = cascade_shadow(lp, sidx);
    }
    vec3 lightColor = light_color_cone[i].rgb * light_extra[i].x * atten * sh;
    float ndl = max(dot(n, l), 0.0);
    float ndv = max(dot(n, v), 1e-4);
    vec3 h = normalize(l + v);
    float ndh = max(dot(n, h), 0.0);
    float vdh = max(dot(v, h), 0.0);
    vec3 irradiance = ndl * lightColor;
    if (clearcoat > 0.0) {
        float ndlcc = max(dot(nn, l), 0.0);
        float ndhcc = max(dot(nn, h), 0.0);
        float alphaCC = pow2(max(clearcoatRough, 0.045));
        ccDirect += ndlcc * lightColor * fresnel(vdh, vec3(0.04), 1.0)
                  * (geom_smith(alphaCC, max(dot(nn, v), 1e-4), ndlcc) * ndf_ggx(alphaCC, ndhcc));
    }
    if (sheenColor != vec3(0.0)) {
        float alphaS = pow2(sheenRough);
        float invAlpha = 1.0 / alphaS;
        float sin2h = max(1.0 - ndh * ndh, 0.0078125);
        float D = (2.0 + invAlpha) * pow(sin2h, invAlpha * 0.5) / (2.0 * PI);
        float V = clamp(1.0 / (4.0 * (ndl + ndv - ndl * ndv)), 0.0, 1.0);
        sheenDirect += irradiance * sheenColor * (D * V);
        float energyComp = 1.0 - max3(sheenColor) * max(IBLSheenBRDF(n, v, sheenRough),
                                                        IBLSheenBRDF(n, l, sheenRough));
        irradiance *= energyComp;
    }
    float alpha = pow2(max(rough, 0.045));
    vec3 specBRDF = aniso > 0.0
        ? anisotropyBRDF(l, v, n, nn, rough, aniso, specularColorBlended, specularF90)
        : fresnel(vdh, specularColorBlended, specularF90) * (geom_smith(alpha, ndv, ndl) * ndf_ggx(alpha, ndh));
    directSpecular += irradiance * specBRDF * multiScatterComp;
    directDiffuse += irradiance * (diffuseContribution * RECIPROCAL_PI) * (1.0 - fresnel(vdh, specularColor, specularF90));
}
void main() {
    vec2 tuv = v_uv * uv_params.xy + uv_params.zw;
    vec3 albedo = ((map_mask & 1) != 0) ? texture(base_map, tuv).rgb : vec3(1.0);
    vec3 diffuseColor = albedo * pbr_base_factor.rgb;
    float alpha = ((map_mask & 32) != 0) ? texture(alpha_map, tuv).a : pbr_base_factor.a;
    if (alpha < 0.005) discard;
    vec3 nn = normalize(v_normal);
    vec3 n = nn;
    if ((map_mask & 2) != 0) {
        vec3 t = normalize(v_tangent.xyz);
        vec3 b = normalize(cross(n, t) * v_tangent.w);
        vec3 tn = texture(normal_map, tuv).xyz * 2.0 - 1.0;
        n = normalize(mat3(t, b, n) * vec3(tn.xy * pbr_params.w, tn.z));
    }
    vec3 dxy = max(abs(dFdx(nn)), abs(dFdy(nn)));
    float geometryRoughness = max(max(dxy.x, dxy.y), dxy.z);
    vec3 orm = ((map_mask & 4) != 0) ? texture(orm_map, tuv).rgb : vec3(1.0);
    float metallic = clamp(orm.b * pbr_params.x, 0.0, 1.0);
    float roughnessFactor = clamp(orm.g * pbr_params.y, 0.0, 1.0);
    float rough = clamp(max(roughnessFactor, 0.045) + geometryRoughness, 0.045, 1.0);
    float ao = ((map_mask & 16) != 0) ? texture(ao_map, tuv).r : orm.r * pbr_params.z;
    float ior = pbr_physical2.y > 1.0 ? pbr_physical2.y : 1.5;
    vec3 specularColor = min(vec3(pow2((ior - 1.0) / (ior + 1.0))), vec3(1.0));
    vec3 specularColorBlended = mix(specularColor, diffuseColor, metallic);
    float specularF90 = 1.0;
    vec3 diffuseContribution = diffuseColor * (1.0 - metallic);
    float clearcoat = clamp(pbr_physical.x, 0.0, 1.0);
    float clearcoatRough = clamp(max(pbr_physical.y, 0.045) + geometryRoughness, 0.045, 1.0);
    vec3 sheenColor = pbr_sheen_color;
    float sheenRough = clamp(pbr_physical.w, 0.0001, 1.0);
    float transmission = clamp(pbr_physical2.x, 0.0, 1.0);
    float thickness = pbr_physical2.z;
    float aniso = clamp(pbr_physical2.w, 0.0, 1.0);
    vec3 v = normalize(camera_pos - v_world_pos);
    vec2 dfg = textureLod(brdf_lut, vec2(rough, clamp(dot(n, v), 0.0, 1.0)), 0.0).rg;
    float EssMs = dfg.x + dfg.y;
    vec3 multiScatterComp = 1.0 + specularColorBlended * (1.0 / max(EssMs, 1e-4) - 1.0);
    vec3 directDiffuse = vec3(0.0), directSpecular = vec3(0.0);
    vec3 ccDirect = vec3(0.0), sheenDirect = vec3(0.0);
    int count = clamp(int(globals.x), 0, 16);
    for (int i = 0; i < 16; i++) {
        if (i >= count) break;
        shade_light(i, n, v, nn, diffuseContribution, specularColor, specularColorBlended,
                    specularF90, rough, clearcoat, clearcoatRough, sheenColor, sheenRough,
                    multiScatterComp, aniso, directDiffuse, directSpecular, ccDirect, sheenDirect);
    }
    // PMREM-like split-sum IBL: mip 5 is the cosine-convolved diffuse radiance.
    vec3 irradiance = PI * textureLod(ibl_cube, n, 5.0).rgb * ibl_intensity;
    vec3 singleD = vec3(0.0), multiD = vec3(0.0);
    vec3 singleM = vec3(0.0), multiM = vec3(0.0);
    computeMultiscattering(dfg, specularColor, specularF90, singleD, multiD);
    computeMultiscattering(dfg, diffuseColor, specularF90, singleM, multiM);
    vec3 single = mix(singleD, singleM, metallic);
    vec3 multi = mix(multiD, multiM, metallic);
    vec3 indirectDiffuse = irradiance * (diffuseContribution * RECIPROCAL_PI) * (1.0 - single - multi) * ao;
    vec3 rDir = normalize(mix(reflect(-v, n), n, pow4(rough)));
    vec3 radiance = textureLod(ibl_cube, rDir, roughnessToMip(rough)).rgb * ibl_intensity;
    vec3 indirectSpecular = radiance * (single + multi) * ao;
    vec3 sheenIndirect = vec3(0.0);
    if (sheenColor != vec3(0.0)) {
        float sheenAlbedo = IBLSheenBRDF(n, v, sheenRough);
        float energyComp = 1.0 - max3(sheenColor) * sheenAlbedo;
        sheenIndirect += irradiance * sheenColor * sheenAlbedo * RECIPROCAL_PI * ao;
        indirectDiffuse *= energyComp;
        indirectSpecular *= energyComp;
    }
    vec3 ccIndirect = vec3(0.0);
    if (clearcoat > 0.0) {
        vec3 ccDir = normalize(mix(reflect(-v, nn), nn, pow4(clearcoatRough)));
        vec3 ccRad = textureLod(ibl_cube, ccDir, roughnessToMip(clearcoatRough)).rgb * ibl_intensity;
        vec2 dfgCC = textureLod(brdf_lut, vec2(clearcoatRough, clamp(dot(nn, v), 0.0, 1.0)), 0.0).rg;
        ccIndirect += ccRad * EnvironmentBRDF(vec3(0.04), 1.0, dfgCC);
    }
    vec3 totalDiffuse = directDiffuse + indirectDiffuse;
    vec3 totalSpecular = directSpecular + indirectSpecular;
    if (transmission > 0.0) {
        vec3 refr = refract(-v, n, 1.0 / ior);
        vec3 ray = normalize(refr) * thickness * pbr_model_scale;
        vec4 ndc = view_proj * vec4(v_world_pos + ray, 1.0);
        vec2 uvT = ndc.xy / max(abs(ndc.w), 1e-4) * 0.5 + 0.5;
        float lodT = log2(max(transmission_size.x, 2.0))
                   * clamp(rough * clamp(ior * 2.0 - 2.0, 0.0, 1.0), 0.0, 1.0);
        vec4 tSample = textureLod(transmission_sampler, clamp(uvT, 0.0, 1.0), lodT);
        vec3 attCoeff = -log(max(pbr_attenuation_color, vec3(1e-4))) / max(pbr_attenuation_distance, 1e-4);
        vec3 transmittance = diffuseContribution * exp(-attCoeff * length(ray));
        vec3 F = EnvironmentBRDF(specularColorBlended, specularF90,
                                 textureLod(brdf_lut, vec2(rough, clamp(dot(n, v), 0.0, 1.0)), 0.0).rg);
        totalDiffuse = mix(totalDiffuse, (1.0 - F) * transmittance * tSample.rgb, transmission);
    }
    vec3 em = ((map_mask & 8) != 0) ? texture(emissive_map, tuv).rgb : vec3(1.0);
    vec3 color = totalDiffuse + totalSpecular + pbr_emissive.rgb * pbr_emissive.w * em;
    if (sheenColor != vec3(0.0)) color += sheenDirect + sheenIndirect;
    if (clearcoat > 0.0) {
        vec3 Fcc = fresnel(clamp(dot(nn, v), 0.0, 1.0), vec3(0.04), 1.0);
        color = color * (1.0 - clearcoat * Fcc) + (ccDirect + ccIndirect) * clearcoat;
    }
    int tm = int(globals.z);
    if (tm == 1) color = aces(color * globals.y);
    else if (tm == 2) color = agx(color * globals.y);
    else color *= globals.y;
    out_color = vec4(srgb(clamp(color, 0.0, 1.0)), alpha);
}
`;

export const GLSL_POST_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 7) in vec2 uv;
out vec2 v_uv;
void main() { v_uv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const GLSL_POST_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D hdr_tex;
uniform sampler2D bloom_tex;
uniform vec4 post_params;
uniform vec2 post_dir;
uniform float post_fxaa;
out vec4 out_color;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232,
               0.0, 1.0);
}
vec3 agx(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 e = vec3(
        0.842479062253094 * c.r + 0.0784335999999992 * c.g + 0.0792237451477643 * c.b,
        0.0423282422610123 * c.r + 0.878468636469772 * c.g + 0.0791661274605434 * c.b,
        0.0423756549057051 * c.r + 0.0784336 * c.g + 0.879142973793104 * c.b);
    vec3 t = agxContrast((clamp(log2(max(e, vec3(1e-10))), -12.47393, 4.026069)
                          + 12.47393) / 16.5);
    vec3 o = vec3(
         1.19687900512017 * t.r - 0.0980208811401368 * t.g - 0.0990297440797205 * t.b,
        -0.0528968517574562 * t.r + 1.15190312990417 * t.g - 0.0989611768448433 * t.b,
        -0.0529716355144438 * t.r - 0.0980434501171241 * t.g + 1.15107367264116 * t.b);
    return pow(clamp(o, 0.0, 1.0), vec3(2.2));
}
vec3 srgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055,
               step(vec3(0.0031308), c));
}
void main() {
    int mode = int(post_params.w);
    if (mode == 0) {
        vec3 c = texture(hdr_tex, v_uv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        out_color = vec4(c * smoothstep(0.8, 1.6, l), 1.0);
        return;
    }
    if (mode == 1) {
        vec3 c = texture(hdr_tex, v_uv).rgb * 0.227027;
        c += (texture(hdr_tex, v_uv + post_dir * 1.384615).rgb
            + texture(hdr_tex, v_uv - post_dir * 1.384615).rgb) * 0.316216;
        c += (texture(hdr_tex, v_uv + post_dir * 3.230769).rgb
            + texture(hdr_tex, v_uv - post_dir * 3.230769).rgb) * 0.070270;
        out_color = vec4(c, 1.0);
        return;
    }
    vec2 tx = 1.0 / vec2(textureSize(hdr_tex, 0));
    vec3 c = texture(hdr_tex, v_uv).rgb;
    vec3 nw = texture(hdr_tex, v_uv + vec2(-tx.x, tx.y)).rgb;
    vec3 ne = texture(hdr_tex, v_uv + vec2( tx.x, tx.y)).rgb;
    vec3 sw = texture(hdr_tex, v_uv + vec2(-tx.x,-tx.y)).rgb;
    vec3 se = texture(hdr_tex, v_uv + vec2( tx.x,-tx.y)).rgb;
    vec3 luma = vec3(0.299, 0.587, 0.114);
    float lum = dot(c, luma);
    float lmin = min(lum, min(min(dot(nw, luma), dot(ne, luma)), min(dot(sw, luma), dot(se, luma))));
    float lmax = max(lum, max(max(dot(nw, luma), dot(ne, luma)), max(dot(sw, luma), dot(se, luma))));
    if (lmax - lmin > max(0.0312, lum * 0.125))
        c = mix(c, (nw + ne + sw + se) * 0.25, 0.5 * post_fxaa);
    c += texture(bloom_tex, v_uv).rgb * post_params.z;
    c *= post_params.x;
    int tm = int(post_params.y);
    c = tm == 1 ? aces(c) : tm == 2 ? agx(c) : clamp(c, 0.0, 1.0);
    out_color = vec4(srgb(c), 1.0);
}
`;

export const WGSL_PBR_VS = `const MAX_LIGHTS: u32 = 16u;
const CSM_CASCADES: u32 = 4u;
struct FrameUBO {
    view_proj: mat4x4f,
    view: mat4x4f,
    inv_view_proj: mat4x4f,
    camera: vec4f,
    params: vec4f,
};
struct LightV2 { c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f };
struct LightsUBO { header: vec4f, data: array<LightV2, 16> };
struct EnvUBO { sh: array<vec4f, 9>, ambient: vec4f, params: vec4f };
struct ShadowUBO {
    cascade: array<mat4x4f, 4>,
    splits: vec4f,
    bias: vec4f,
    params: vec4f,
};
struct SkinUBO { joints: array<mat4x4f, 64> };
struct MorphUBO { weights: array<vec4f, 4>, params: vec4f };
@group(0) @binding(0) var<uniform> frame: FrameUBO;
@group(0) @binding(1) var<uniform> lights: LightsUBO;
@group(0) @binding(2) var<uniform> env: EnvUBO;
@group(0) @binding(3) var<uniform> shadow: ShadowUBO;
@group(3) @binding(0) var<uniform> skin: SkinUBO;
@group(3) @binding(1) var<uniform> morph: MorphUBO;
@group(3) @binding(2) var<storage, read> morph_delta: array<vec4f>;
struct VSIn {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv0: vec2f,
    @location(3) uv1: vec2f,
    @location(4) tangent: vec4f,
    @location(5) joints: vec4u,
    @location(6) weights: vec4f,
    @location(7) color: vec4f,
    @location(8) m0: vec4f,
    @location(9) m1: vec4f,
    @location(10) m2: vec4f,
    @location(11) m3: vec4f,
    @location(12) instance: vec4f,
    @location(13) tint: vec4f,
};
struct VSOut {
    @builtin(position) pos: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) tangent: vec4f,
    @location(3) uv0: vec2f,
    @location(4) uv1: vec2f,
    @location(5) color: vec4f,
    @location(6) material: vec4f,
    @location(7) view_pos: vec3f,
};
@vertex fn vs(@builtin(vertex_index) vid: u32, i: VSIn) -> VSOut {
    var p = i.position;
    var n = i.normal;
    var t = i.tangent.xyz;
    let skinCount = u32(morph.params.x + 0.5);
    if skinCount > 0u {
        let j = i.joints;
        let w = i.weights;
        let sk = skin.joints[min(j.x, skinCount - 1u)] * w.x
               + skin.joints[min(j.y, skinCount - 1u)] * w.y
               + skin.joints[min(j.z, skinCount - 1u)] * w.z
               + skin.joints[min(j.w, skinCount - 1u)] * w.w;
        p = (sk * vec4f(p, 1.0)).xyz;
        n = (sk * vec4f(n, 0.0)).xyz;
        t = (sk * vec4f(t, 0.0)).xyz;
    }
    let morphCount = min(u32(morph.params.y + 0.5), 16u);
    let vertexCount = u32(morph.params.z + 0.5);
    let base = u32(morph.params.w + 0.5) + vid * 3u;
    for (var k = 0u; k < morphCount; k = k + 1u) {
        let w = morph.weights[k / 4u][k % 4u];
        let off = base + k * vertexCount * 3u;
        p += morph_delta[off].xyz * w;
        n += morph_delta[off + 1u].xyz * w;
        t += morph_delta[off + 2u].xyz * w;
    }
    let model = mat4x4f(i.m0, i.m1, i.m2, i.m3);
    let world = model * vec4f(p, 1.0);
    var o: VSOut;
    o.pos = frame.view_proj * world;
    o.world_pos = world.xyz;
    o.normal = normalize((model * vec4f(n, 0.0)).xyz);
    o.tangent = vec4f(normalize((model * vec4f(t, 0.0)).xyz), i.tangent.w);
    o.uv0 = i.uv0;
    o.uv1 = i.uv1;
    o.color = i.color * i.tint;
    o.material = i.instance;
    o.view_pos = (frame.view * world).xyz;
    return o;
}
`;

export const WGSL_PBR_FS = `const PI: f32 = 3.14159265359;
const RECIPROCAL_PI: f32 = 0.31830988618;
const MAX_LIGHTS: u32 = 16u;
const CSM_CASCADES: u32 = 4u;
struct FrameUBO {
    view_proj: mat4x4f,
    view: mat4x4f,
    inv_view_proj: mat4x4f,
    camera: vec4f,
    params: vec4f,
};
struct LightV2 { c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f };
struct LightsUBO { header: vec4f, data: array<LightV2, 16> };
struct EnvUBO { sh: array<vec4f, 9>, ambient: vec4f, params: vec4f };
struct ShadowUBO {
    cascade: array<mat4x4f, 4>,
    splits: vec4f,
    bias: vec4f,
    params: vec4f,
};
@group(0) @binding(0) var<uniform> frame: FrameUBO;
@group(0) @binding(1) var<uniform> lights: LightsUBO;
@group(0) @binding(2) var<uniform> env: EnvUBO;
@group(0) @binding(3) var<uniform> shadow: ShadowUBO;
@group(1) @binding(0) var tex_base: texture_2d<f32>;
@group(1) @binding(1) var tex_normal: texture_2d<f32>;
@group(1) @binding(2) var tex_orm: texture_2d<f32>;
@group(1) @binding(3) var tex_emissive: texture_2d<f32>;
@group(1) @binding(4) var tex_ao: texture_2d<f32>;
@group(1) @binding(5) var tex_alpha: texture_2d<f32>;
@group(1) @binding(6) var tex_sampler: sampler;
@group(2) @binding(0) var ibl_cubemap: texture_cube<f32>;
@group(2) @binding(1) var brdf_lut: texture_2d<f32>;
@group(2) @binding(2) var shadow_csm: texture_depth_2d_array;
@group(2) @binding(3) var shadow_sampler: sampler_comparison;
@group(2) @binding(4) var env_sampler: sampler;
struct VSOut {
    @builtin(position) pos: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) tangent: vec4f,
    @location(3) uv0: vec2f,
    @location(4) uv1: vec2f,
    @location(5) color: vec4f,
    @location(6) material: vec4f,
    @location(7) view_pos: vec3f,
};
struct Physical {
    clearcoat: f32,
    clearcoat_rough: f32,
    sheen: f32,
    sheen_rough: f32,
    transmission: f32,
    anisotropy: f32,
    ior: f32,
    thickness: f32,
    atten_dist: f32,
};
// Physical layers ride on spare finite f32 channels of the frozen UBOs:
// frame.params.z = q7(clearcoat) + 128*q7(clearcoat_rough) + 16384*q7(sheen)
// frame.params.w = q7(sheen_rough) + 128*q7(transmission) + 16384*q7(anisotropy)
// env.params.w   = ior * 4096 (0 defaults to 1.5)
// frame.camera.w = thickness; env.ambient.a = attenuation distance (0 -> 1e9)
fn decode_physical() -> Physical {
    let a = u32(clamp(frame.params.z, 0.0, 2097151.0) + 0.5);
    let b = u32(clamp(frame.params.w, 0.0, 2097151.0) + 0.5);
    var p: Physical;
    p.clearcoat = f32(a & 127u) / 127.0;
    p.clearcoat_rough = f32((a >> 7u) & 127u) / 127.0;
    p.sheen = f32((a >> 14u) & 127u) / 127.0;
    p.sheen_rough = f32(b & 127u) / 127.0;
    p.transmission = f32((b >> 7u) & 127u) / 127.0;
    p.anisotropy = f32((b >> 14u) & 127u) / 127.0;
    p.ior = select(1.5, env.params.w / 4096.0, env.params.w > 1.0);
    p.thickness = max(frame.camera.w, 0.0);
    p.atten_dist = select(1e9, env.ambient.a, env.ambient.a > 0.0);
    return p;
}
fn pow2(x: f32) -> f32 { return x * x; }
fn pow4(x: f32) -> f32 { let x2 = x * x; return x2 * x2; }
fn ndf_ggx(alpha: f32, ndh: f32) -> f32 {
    let a2 = alpha * alpha;
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return RECIPROCAL_PI * a2 / max(denom * denom, 1e-8);
}
// Height-correlated Smith GGX visibility (three.js r188 / CPU visibility_smith_ggx).
fn visibility_smith_ggx(alpha: f32, ndv: f32, ndl: f32) -> f32 {
    let a2 = alpha * alpha;
    let gv = ndl * sqrt(a2 + (1.0 - a2) * ndv * ndv);
    let gl = ndv * sqrt(a2 + (1.0 - a2) * ndl * ndl);
    return 0.5 / max(gv + gl, 1e-6);
}
// Schlick Fresnel with grazing limit f90 (exp2 form, matching GLSL_PBR_FS).
fn fresnel_schlick(c: f32, f0: vec3f, f90: f32) -> vec3f {
    let fres = exp2((-5.55473 * c - 6.98316) * c);
    return f0 * (1.0 - fres) + vec3f(f90 * fres);
}
fn environment_brdf(spec: vec3f, f90: f32, fab: vec2f) -> vec3f {
    return spec * fab.x + vec3f(f90 * fab.y);
}
fn compute_multiscattering(fab: vec2f, spec: vec3f, f90: f32,
                           single: ptr<function, vec3f>, multi: ptr<function, vec3f>) {
    let FssEss = environment_brdf(spec, f90, fab);
    let Ems = 1.0 - (fab.x + fab.y);
    let Favg = spec + (vec3f(1.0) - spec) * 0.047619;
    *multi += FssEss * Favg / (vec3f(1.0) - vec3f(Ems) * Favg) * Ems;
    *single += FssEss;
}
fn iblsheen_brdf(n: vec3f, v: vec3f, rough: f32) -> f32 {
    let dotNV = clamp(dot(n, v), 0.0, 1.0);
    let r2 = rough * rough;
    let rInv = 1.0 / (rough + 0.1);
    let a = -1.9362 + 1.0678 * rough + 0.4573 * r2 - 0.8469 * rInv;
    let b = -0.6014 + 0.5538 * rough - 0.4670 * r2 - 0.1255 * rInv;
    return clamp(exp(a * dotNV + b), 0.0, 1.0);
}
fn anisotropy_brdf(l: vec3f, v: vec3f, n: vec3f, nn: vec3f, tangent: vec4f,
                   rough: f32, aniso: f32, spec: vec3f, f90: f32) -> vec3f {
    let alpha = pow2(max(rough, 0.045));
    let alphaT = mix(alpha, 1.0, pow2(clamp(aniso, 0.0, 1.0)));
    let t = normalize(tangent.xyz);
    let b = normalize(cross(nn, t) * tangent.w);
    let h = normalize(l + v);
    let ndv = max(dot(n, v), 1e-4);
    let ndl = max(dot(n, l), 0.0);
    let ndh = max(dot(n, h), 0.0);
    let a2 = alphaT * alpha;
    let d = vec3f(alpha * dot(t, h), alphaT * dot(b, h), a2 * ndh);
    let w2 = a2 / max(dot(d, d), 1e-8);
    let D = RECIPROCAL_PI * a2 * w2 * w2;
    let lv = vec3f(alphaT * dot(t, v), alpha * dot(b, v), ndv);
    let ll = vec3f(alphaT * dot(t, l), alpha * dot(b, l), ndl);
    let V = 0.5 / max(ndl * length(lv) + ndv * length(ll), 1e-6);
    return fresnel_schlick(max(dot(v, h), 0.0), spec, f90) * (V * D);
}
fn roughness_to_mip(r: f32, levels: f32) -> f32 {
    let rr = clamp(r, 0.0, 1.0);
    return levels * rr * (2.0 - rr);
}
fn sh9_irradiance(n: vec3f) -> vec3f {
    let x = n.x; let y = n.y; let z = n.z;
    // Ramamoorthi cosine-convolved bands (lambda = 1, 2/3, 1/4) matching
    // SphericalHarmonics3.get_irradiance / PI in the CPU renderer.
    var e = env.sh[0].xyz * 0.282095;
    e += env.sh[1].xyz * (0.325735333 * y);
    e += env.sh[2].xyz * (0.325735333 * z);
    e += env.sh[3].xyz * (0.325735333 * x);
    e += env.sh[4].xyz * (0.273137 * x * y);
    e += env.sh[5].xyz * (0.273137 * y * z);
    e += env.sh[6].xyz * (0.078848 * (3.0 * z * z - 1.0));
    e += env.sh[7].xyz * (0.273137 * x * z);
    e += env.sh[8].xyz * (0.1365685 * (x * x - y * y));
    return max(e, vec3f(0.0));
}
fn shadow_csm_pcf(wpos: vec3f, n: vec3f, vpos: vec3f, idx: u32) -> f32 {
    var c = min(idx, 3u);
    for (var k = 0u; k < CSM_CASCADES; k = k + 1u) {
        if -vpos.z < shadow.splits[k] { c = k; break; }
    }
    let lp = shadow.cascade[c] * vec4f(wpos + n * shadow.bias.y, 1.0);
    let ndc = lp.xyz / lp.w;
    let uv = ndc.xy * vec2f(0.5, -0.5) + vec2f(0.5, 0.5);
    if uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z > 1.0 { return 1.0; }
    let depth_ref = ndc.z - shadow.bias.x;
    let texel = shadow.params.zw;
    var sum = 0.0;
    for (var y = -1; y <= 1; y = y + 1) {
        for (var x = -1; x <= 1; x = x + 1) {
            let o = vec2f(f32(x), f32(y)) * texel;
            sum += textureSampleCompareLevel(shadow_csm, shadow_sampler, uv + o, c, depth_ref);
        }
    }
    return mix(1.0, sum / 9.0, shadow.bias.w);
}
@fragment fn fs(i: VSOut) -> @location(0) vec4f {
    let base = textureSample(tex_base, tex_sampler, i.uv0) * i.color;
    let alpha = textureSample(tex_alpha, tex_sampler, i.uv0).a * base.a;
    if alpha < i.material.y { discard; }
    let nmap = textureSample(tex_normal, tex_sampler, i.uv0).xyz * 2.0 - 1.0;
    let nn = normalize(i.normal);
    let tan = normalize(i.tangent.xyz - nn * dot(nn, i.tangent.xyz));
    let bit = cross(nn, tan) * i.tangent.w;
    let nScale = select(1.0, i.material.x, i.material.x > 0.0);
    let n = normalize(tan * (nmap.x * nScale) + bit * (nmap.y * nScale) + nn * nmap.z);
    let dxy = max(abs(dpdx(nn)), abs(dpdy(nn)));
    let geometryRoughness = max(max(dxy.x, dxy.y), dxy.z);
    let v = normalize(frame.camera.xyz - i.world_pos);
    let orm = textureSample(tex_orm, tex_sampler, i.uv0);
    let roughness = clamp(max(clamp(orm.g * i.material.z, 0.0, 1.0), 0.045) + geometryRoughness, 0.045, 1.0);
    let metallic = clamp(orm.b * i.material.w, 0.0, 1.0);
    let ao = orm.r * textureSample(tex_ao, tex_sampler, i.uv0).r;
    let phys = decode_physical();
    let albedo = base.rgb;
    let ior = max(phys.ior, 1.0);
    let specularColor = vec3f(pow2((ior - 1.0) / (ior + 1.0)));
    let f0 = mix(specularColor, albedo, metallic);
    let f90 = 1.0;
    let diffuseContribution = albedo * (1.0 - metallic);
    let clearcoat = clamp(phys.clearcoat, 0.0, 1.0);
    let clearcoatRough = clamp(max(phys.clearcoat_rough, 0.045) + geometryRoughness, 0.045, 1.0);
    let sheenColor = vec3f(phys.sheen);
    let sheenRough = clamp(phys.sheen_rough, 0.0001, 1.0);
    let transmission = clamp(phys.transmission, 0.0, 1.0);
    let ndv = max(dot(n, v), 1e-4);
    let alphaR = pow2(max(roughness, 0.045));
    let dfg = textureSample(brdf_lut, env_sampler, vec2f(roughness, ndv)).rg;
    let EssMs = max(dfg.x + dfg.y, 1e-4);
    let multiScatterComp = vec3f(1.0) + f0 * (1.0 / EssMs - 1.0);
    var directDiffuse = vec3f(0.0);
    var directSpecular = vec3f(0.0);
    var ccDirect = vec3f(0.0);
    var sheenDirect = vec3f(0.0);
    let count = min(u32(lights.header.x + 0.5), MAX_LIGHTS);
    for (var li = 0u; li < count; li = li + 1u) {
        let L = lights.data[li];
        let kind = u32(L.c2.w + 0.5);
        if kind > 4u { continue; }
        var radiance = L.c2.xyz * L.c0.w;
        var ldir = normalize(L.c1.xyz);
        if kind == 1u || kind == 2u {
            let to = L.c0.xyz - i.world_pos;
            let d = length(to);
            ldir = to / max(d, 1e-4);
            let rng = max(L.c1.w, 1e-3);
            let att = clamp(1.0 - pow(d / rng, 4.0), 0.0, 1.0);
            radiance *= att * att / max(d * d, 0.01);
        }
        if kind == 2u {
            let cs = dot(-ldir, normalize(L.c1.xyz));
            radiance *= smoothstep(cos(L.c3.y), cos(L.c3.x), cs);
        }
        if kind == 3u {
            let hemi = clamp(dot(n, normalize(L.c1.xyz)) * 0.5 + 0.5, 0.0, 1.0);
            directDiffuse += diffuseContribution * radiance * hemi;
            continue;
        }
        if kind == 4u {
            directDiffuse += diffuseContribution * radiance;
            continue;
        }
        let ndl = max(dot(n, ldir), 0.0);
        if ndl <= 0.0 { continue; }
        var vis = 1.0;
        if L.c3.w > 0.5 && shadow.params.x > 0.5 {
            vis = shadow_csm_pcf(i.world_pos, n, i.view_pos, u32(L.c3.z + 0.5));
        }
        let lightColor = radiance * vis;
        let h = normalize(ldir + v);
        let ndh = max(dot(n, h), 0.0);
        let vdh = max(dot(v, h), 0.0);
        var irradiance = ndl * lightColor;
        if clearcoat > 0.0 {
            let ndlcc = max(dot(nn, ldir), 0.0);
            let ndhcc = max(dot(nn, h), 0.0);
            let alphaCC = pow2(max(clearcoatRough, 0.045));
            ccDirect += ndlcc * lightColor * fresnel_schlick(vdh, vec3f(0.04), 1.0)
                      * (visibility_smith_ggx(alphaCC, max(dot(nn, v), 1e-4), ndlcc) * ndf_ggx(alphaCC, ndhcc));
        }
        if phys.sheen > 0.0 {
            let alphaS = pow2(sheenRough);
            let invAlpha = 1.0 / alphaS;
            let sin2h = max(1.0 - ndh * ndh, 0.0078125);
            let D = (2.0 + invAlpha) * pow(sin2h, invAlpha * 0.5) / (2.0 * PI);
            let V = clamp(1.0 / (4.0 * (ndl + ndv - ndl * ndv)), 0.0, 1.0);
            sheenDirect += irradiance * sheenColor * (D * V);
            let energyComp = 1.0 - max(sheenColor.r, max(sheenColor.g, sheenColor.b))
                                * max(iblsheen_brdf(n, v, sheenRough), iblsheen_brdf(n, ldir, sheenRough));
            irradiance *= energyComp;
        }
        let specBRDF = select(
            fresnel_schlick(vdh, f0, f90) * (visibility_smith_ggx(alphaR, ndv, ndl) * ndf_ggx(alphaR, ndh)),
            anisotropy_brdf(ldir, v, n, nn, i.tangent, roughness, phys.anisotropy, f0, f90),
            phys.anisotropy > 0.0);
        directSpecular += irradiance * specBRDF * multiScatterComp;
        directDiffuse += irradiance * (diffuseContribution * RECIPROCAL_PI)
                       * (vec3f(1.0) - fresnel_schlick(vdh, specularColor, f90));
    }
    let levels = max(env.params.y, 1.0);
    let shIrr = sh9_irradiance(n) * env.params.x;
    let cosMip = max(levels, 4.0);
    let preIrr = PI * textureSampleLevel(ibl_cubemap, env_sampler, n, cosMip).rgb * env.params.x;
    let irradiance = mix(shIrr, preIrr, 0.5) + env.ambient.rgb;
    var singleD = vec3f(0.0);
    var multiD = vec3f(0.0);
    compute_multiscattering(dfg, specularColor, f90, &singleD, &multiD);
    var singleM = vec3f(0.0);
    var multiM = vec3f(0.0);
    // Metallic indirect specular uses the blended F0 (dielectric F0 -> albedo),
    // never albedo * (1 - metallic) which cancels metals entirely.
    compute_multiscattering(dfg, f0, f90, &singleM, &multiM);
    let single = mix(singleD, singleM, metallic);
    let multi = mix(multiD, multiM, metallic);
    var indirectDiffuse = irradiance * (diffuseContribution * RECIPROCAL_PI)
                        * (vec3f(1.0) - single - multi) * ao;
    let rDir = normalize(mix(reflect(-v, n), n, pow4(roughness)));
    let radiance = textureSampleLevel(ibl_cubemap, env_sampler, rDir, roughness_to_mip(roughness, levels)).rgb * env.params.x;
    var indirectSpecular = radiance * (single + multi) * ao;
    if phys.sheen > 0.0 {
        let sheenAlbedo = iblsheen_brdf(n, v, sheenRough);
        let energyComp = 1.0 - max(sheenColor.r, max(sheenColor.g, sheenColor.b)) * sheenAlbedo;
        sheenDirect += irradiance * sheenColor * sheenAlbedo * RECIPROCAL_PI * ao;
        indirectDiffuse *= energyComp;
        indirectSpecular *= energyComp;
    }
    if clearcoat > 0.0 {
        let ccDir = normalize(mix(reflect(-v, nn), nn, pow4(clearcoatRough)));
        let ccRad = textureSampleLevel(ibl_cubemap, env_sampler, ccDir, roughness_to_mip(clearcoatRough, levels)).rgb * env.params.x;
        let dfgCC = textureSampleLevel(brdf_lut, env_sampler, vec2f(clearcoatRough, clamp(dot(nn, v), 0.0, 1.0)), 0.0).rg;
        ccDirect += ccRad * environment_brdf(vec3f(0.04), 1.0, dfgCC);
    }
    var totalDiffuse = directDiffuse + indirectDiffuse;
    let totalSpecular = directSpecular + indirectSpecular;
    if transmission > 0.0 {
        let refr = refract(-v, n, 1.0 / ior);
        let transmit = textureSampleLevel(ibl_cubemap, env_sampler, refr, roughness_to_mip(roughness, levels)).rgb * env.params.x;
        let attCoeff = -log(max(albedo, vec3f(1e-4))) / max(phys.atten_dist, 1e-4);
        let transmittance = diffuseContribution * exp(-attCoeff * phys.thickness);
        let F = environment_brdf(f0, f90, dfg);
        totalDiffuse = mix(totalDiffuse, (vec3f(1.0) - F) * transmittance * transmit, transmission);
    }
    let emissive = textureSample(tex_emissive, tex_sampler, i.uv0).rgb * env.params.z;
    var hdr = totalDiffuse + totalSpecular + emissive + sheenDirect;
    if clearcoat > 0.0 {
        let Fcc = fresnel_schlick(clamp(dot(nn, v), 0.0, 1.0), vec3f(0.04), 1.0);
        hdr = hdr * (vec3f(1.0) - clearcoat * Fcc) + ccDirect * clearcoat;
    }
    return vec4f(max(hdr, vec3f(0.0)), alpha);
}
`;

export const WGSL_SHADOW_VS = `struct ShadowUBO {
    cascade: array<mat4x4f, 4>,
    splits: vec4f,
    bias: vec4f,
    params: vec4f,
};
@group(0) @binding(0) var<uniform> shadow: ShadowUBO;
@group(0) @binding(1) var<uniform> cascade_idx: vec4f;
struct VSIn {
    @location(0) position: vec3f,
    @location(8) m0: vec4f,
    @location(9) m1: vec4f,
    @location(10) m2: vec4f,
    @location(11) m3: vec4f,
};
@vertex fn vs(i: VSIn) -> @builtin(position) vec4f {
    let model = mat4x4f(i.m0, i.m1, i.m2, i.m3);
    let c = min(u32(cascade_idx.x + 0.5), 3u);
    return shadow.cascade[c] * model * vec4f(i.position, 1.0);
}
`;
