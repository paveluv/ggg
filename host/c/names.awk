# host/c/names.awk - writes the names that a module and its shaders say
# of the GPU's things, each with the number that a WebGPU library has
# for it in C, from that library's own header:
#   awk -f host/c/names.awk .../webgpu.h > names.h
# A texture's format is "rgba8unorm-srgb" to a module and
# WGPUTextureFormat_RGBA8UnormSrgb in the header: the same letters, once
# the case and the dashes are gone (gpu-webgpu.c looks a name up so).
BEGIN {
  split("TextureFormat VertexFormat BlendFactor BlendOperation " \
        "CompareFunction StencilOperation FeatureName " \
        "WGSLLanguageFeatureName TextureViewDimension AddressMode " \
        "PrimitiveTopology CullMode FrontFace", kinds, " ")
  for (k in kinds) wanted[kinds[k]] = 1
  print "// Written by host/c/names.awk of a library's webgpu.h."
}
match($0, /^ *WGPU[A-Za-z]+_[A-Za-z0-9]+ = /) {
  word = $1
  cut = index(word, "_")
  kind = substr(word, 5, cut - 5)
  if (!(kind in wanted)) next
  rows[kind] = rows[kind] "  { \"" tolower(substr(word, cut + 1)) "\", " \
    word " },\n"
}
END {
  for (kind in rows) {
    print "static const Name NAMES_" kind "[] = {\n" rows[kind] \
      "  { 0, 0 },\n};"
  }
}
