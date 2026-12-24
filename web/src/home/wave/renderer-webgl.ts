import type { RendererOptions, WaveRenderer } from './renderer'

/*
 * One full-screen triangle; the fragment shader samples the field texture.
 *
 * The field is uploaded as a single-channel 32-bit float texture (R32F).
 * WebGL2 cannot filter those without an extension, so the shader fetches the
 * four surrounding nodes and blends them itself. Lighting comes from the
 * surface slope, so ripples read as a liquid surface rather than a heat map.
 */

const VERTEX = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  // Three vertices covering the screen: (-1,-1), (3,-1), (-1,3).
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uField;
uniform vec2 uGrid;        // nx, ny
uniform float uInvAmp;     // 1 / height drawn at full color
uniform vec3 uBg;
uniform vec3 uNeg;
uniform vec3 uPos;
uniform vec3 uSheen;

in vec2 vUv;
out vec4 outColor;

float node(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(uGrid) - 1);
  return texelFetch(uField, p, 0).r;
}

// Bilinear sample at a position in node units (0 .. n-1).
float field(vec2 g) {
  vec2 f = floor(g);
  vec2 t = g - f;
  ivec2 i = ivec2(f);
  float a = node(i);
  float b = node(i + ivec2(1, 0));
  float c = node(i + ivec2(0, 1));
  float d = node(i + ivec2(1, 1));
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}

// Small per-pixel noise to hide banding in the dark gradients.
float dither(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5;
}

void main() {
  // Texture row 0 is the top of the field; screen v = 0 is the bottom.
  vec2 g = vec2(vUv.x, 1.0 - vUv.y) * (uGrid - 1.0);
  float u = field(g);

  // Slope from central differences, in field units per node.
  float e = 0.75;
  float sx = (field(g + vec2(e, 0.0)) - field(g - vec2(e, 0.0))) / (2.0 * e);
  float sy = (field(g + vec2(0.0, e)) - field(g - vec2(0.0, e))) / (2.0 * e);
  vec3 n = normalize(vec3(-sx * uInvAmp * 4.0, sy * uInvAmp * 4.0, 1.0));

  // Cyan below rest, background at rest, amber above.
  float v = clamp(u * uInvAmp, -1.0, 1.0);
  float m = 1.0 - (1.0 - abs(v)) * (1.0 - abs(v));
  vec3 color = mix(uBg, v < 0.0 ? uNeg : uPos, m * 0.9);

  // Soft light from the upper left. Measured against a flat surface, so
  // still water stays exactly the background color.
  vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float flatSpec = pow(H.z, 80.0);
  float spec = max(pow(max(dot(n, H), 0.0), 80.0) - flatSpec, 0.0);
  float diffuse = dot(n, L) - L.z;
  color += uSheen * (spec * 0.45 + diffuse * 0.16);

  color += dither(gl_FragCoord.xy) / 255.0;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('could not create shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`shader did not compile: ${log}`)
  }
  return shader
}

interface GpuResources {
  program: WebGLProgram
  vertex: WebGLShader
  fragment: WebGLShader
  vao: WebGLVertexArrayObject
  texture: WebGLTexture
  uniforms: Record<'grid' | 'invAmp' | 'bg' | 'neg' | 'pos' | 'sheen', WebGLUniformLocation | null>
  /** Size of the texture's storage, to know when to reallocate. */
  texW: number
  texH: number
}

/**
 * Returns null if WebGL2 is unavailable, so the caller can use Canvas 2D.
 * `onFailed` is called if the context is lost and not restored in time; the
 * caller should then replace the canvas and fall back.
 */
export function createWebGLRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions,
  onFailed: () => void,
): WaveRenderer | null {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
  })
  if (!gl) return null

  let res: GpuResources | null = null
  let lost = false
  let restoreTimer: ReturnType<typeof setTimeout> | undefined
  let last: { field: Float32Array; nx: number; ny: number } | null = null

  const init = (): GpuResources => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`shader program did not link: ${gl.getProgramInfoLog(program)}`)
    }
    const vao = gl.createVertexArray()
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

    gl.useProgram(program)
    const u = (name: string) => gl.getUniformLocation(program, name)
    const uniforms = {
      grid: u('uGrid'),
      invAmp: u('uInvAmp'),
      bg: u('uBg'),
      neg: u('uNeg'),
      pos: u('uPos'),
      sheen: u('uSheen'),
    }
    gl.uniform1i(u('uField'), 0)
    gl.uniform3fv(uniforms.bg, options.palette.background)
    gl.uniform3fv(uniforms.neg, options.palette.negative)
    gl.uniform3fv(uniforms.pos, options.palette.positive)
    gl.uniform3fv(uniforms.sheen, options.palette.sheen)
    gl.uniform1f(uniforms.invAmp, 1 / options.amplitude)
    return { program, vertex, fragment, vao, texture, uniforms, texW: 0, texH: 0 }
  }

  const release = () => {
    if (!res) return
    gl.deleteTexture(res.texture)
    gl.deleteVertexArray(res.vao)
    gl.deleteProgram(res.program)
    gl.deleteShader(res.vertex)
    gl.deleteShader(res.fragment)
    res = null
  }

  const onLost = (e: Event) => {
    // Tell the browser we want the context back.
    e.preventDefault()
    lost = true
    res = null // the objects died with the context
    restoreTimer = setTimeout(onFailed, 3000)
  }
  const onRestored = () => {
    clearTimeout(restoreTimer)
    lost = false
    try {
      res = init()
      if (last) renderer.draw(last.field, last.nx, last.ny)
    } catch {
      onFailed()
    }
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  try {
    res = init()
  } catch {
    canvas.removeEventListener('webglcontextlost', onLost)
    canvas.removeEventListener('webglcontextrestored', onRestored)
    return null
  }

  const renderer: WaveRenderer = {
    kind: 'webgl2',
    draw(field, nx, ny) {
      last = { field, nx, ny }
      if (lost || !res) return
      gl.bindTexture(gl.TEXTURE_2D, res.texture)
      if (res.texW !== nx || res.texH !== ny) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, nx, ny, 0, gl.RED, gl.FLOAT, field)
        res.texW = nx
        res.texH = ny
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, ny, gl.RED, gl.FLOAT, field)
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(res.program)
      gl.uniform2f(res.uniforms.grid, nx, ny)
      gl.bindVertexArray(res.vao)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    resize(w, h, ratio) {
      const width = Math.max(1, Math.round(w * ratio))
      const height = Math.max(1, Math.round(h * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
    },
    dispose() {
      clearTimeout(restoreTimer)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      // Delete every GPU object we made. The context itself is left alone:
      // it belongs to the canvas, which React may reuse (development mode
      // mounts components twice), and it is freed with the canvas.
      if (!lost) release()
      last = null
    },
  }
  return renderer
}

/** For testing the lost-context path by hand: ?debug adds a button for it. */
export function loseContextForTesting(canvas: HTMLCanvasElement): boolean {
  const gl = canvas.getContext('webgl2')
  const ext = gl?.getExtension('WEBGL_lose_context')
  if (!ext) return false
  ext.loseContext()
  setTimeout(() => ext.restoreContext(), 1000)
  return true
}
