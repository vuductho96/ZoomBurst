/** Bake a small tonal separation pass once. The game still composites on Canvas2D. */
export function shadeAtlas(source: HTMLCanvasElement) {
  const gpu=document.createElement('canvas')
  gpu.width=source.width;gpu.height=source.height
  const gl=gpu.getContext('webgl',{alpha:true,premultipliedAlpha:false})
  if(!gl)return source
  const vertex=gl.createShader(gl.VERTEX_SHADER), fragment=gl.createShader(gl.FRAGMENT_SHADER)
  const program=gl.createProgram(), mesh=gl.createBuffer(), texture=gl.createTexture()
  if(!vertex||!fragment||!program||!mesh||!texture)return source
  try {
    gl.shaderSource(vertex,'attribute vec2 p; varying vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }')
    gl.shaderSource(fragment,`
      precision mediump float;
      varying vec2 uv;
      uniform sampler2D atlas;
      void main() {
        vec4 p = texture2D(atlas,uv);
        float value = max(max(p.r,p.g),p.b);
        float gray = dot(p.rgb,vec3(.299,.587,.114));
        vec3 saturated = clamp(mix(vec3(gray),p.rgb,1.13),0.,1.);
        float core = smoothstep(.75,1.,value);
        gl_FragColor = vec4(mix(saturated*.92,p.rgb,core),p.a);
      }
    `)
    gl.compileShader(vertex);gl.compileShader(fragment)
    if(!gl.getShaderParameter(vertex,gl.COMPILE_STATUS)||!gl.getShaderParameter(fragment,gl.COMPILE_STATUS))return source
    gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))return source
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW)
    const xy=gl.getAttribLocation(program,'p')
    gl.enableVertexAttribArray(xy);gl.vertexAttribPointer(xy,2,gl.FLOAT,false,0,0)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)
    gl.viewport(0,0,gpu.width,gpu.height)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)return source
    const baked=document.createElement('canvas')
    baked.width=source.width;baked.height=source.height
    const ctx=baked.getContext('2d')
    if(!ctx)return source
    ctx.drawImage(gpu,0,0)
    return baked
  } finally {
    gl.deleteBuffer(mesh);gl.deleteTexture(texture);gl.deleteProgram(program)
    gl.deleteShader(vertex);gl.deleteShader(fragment)
  }
}
