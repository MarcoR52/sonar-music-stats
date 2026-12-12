// The backgrounds of Wrapped: light that moves over black, computed live on the graphics card. Every picture is a
// height (0 to 1) turned into colour by a ramp, like a thermal camera. Four ways of making the height:
//   pulse    waves leaving a point, like Sonar's logo
//   ribbon   a folded band of light
//   rays     streaks flying out of a point
//   horizon  the edge of a planet with light underneath

const GLOW_KINDS = { pulse: 0, ribbon: 1, rays: 2, horizon: 3 };
const GLOW_RAMPS = {
  violet: ['#101012', '#2b1a96', '#5f4dff', '#62c9ff', '#6b9a12', '#ecffb4'],
  coral: ['#101012', '#5c0e16', '#ff3d31', '#5d5cff', '#55e2ea', '#5bc22c'],
  lime: ['#101012', '#1c4a0d', '#5cb81c', '#ff5249', '#6b64ff', '#72e6f3'],
};
const GLOW_MAX = 1280;

const GLOW_SHADER = `
precision highp float;
uniform vec2 size;
uniform float time, seed, reach;
uniform int kind;
uniform vec2 a, b;       // where the light comes from, in the units of p
uniform vec4 quiet;      // rectangle with text: the light fades around it
uniform vec3 ramp[6];

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float v = 0.0, k = 0.5;
  for (int i = 0; i < 4; i++) { v += k * noise(p); p = p * 2.03 + 17.1; k *= 0.5; }
  return v;
}
float pulse(vec2 p, vec2 c, float turn) {
  vec2 d = p - c;
  d *= 1.0 + 0.05 * (clouds(p * 1.6 + time * 0.05 + turn) - 0.5);
  float r = length(d);
  float crest = 0.5 + 0.5 * cos(r * 24.0 / reach - time * 0.9 + turn);
  // the light is strongest looking at the middle of the picture
  vec2 in_ = normalize(-c + vec2(1e-4));
  float beam = smoothstep(0.1, 1.0, dot(d / max(r, 1e-4), in_));
  return pow(crest, 1.4) * exp(-pow(r * 1.75 / reach, 2.0)) * (0.1 + 0.9 * beam) * 1.15;
}
float ribbon(vec2 p) {
  vec2 dir = normalize(b - a);
  vec2 q = vec2(dot(p - a, dir), dot(p - a, vec2(-dir.y, dir.x)));
  float fold = clouds(q * vec2(1.1, 1.7) + vec2(time * 0.05, seed));
  float y = q.y + (fold - 0.5) * 0.75 * reach;
  float band = exp(-pow(y / (0.2 * reach), 2.0));
  float oil = clouds(q * vec2(1.6, 3.2) + fold * 2.6 + vec2(-time * 0.07, seed * 3.0));
  return band * (0.15 + 1.25 * oil) * smoothstep(-0.35, 0.25, q.x + 0.5);
}
float rays(vec2 p) {
  vec2 d = p - a;
  float r = length(d), v = 0.0;
  for (int l = 0; l < 3; l++) {
    float n = 26.0 + float(l) * 17.0;
    float at = (atan(d.y, d.x) / 6.28318 + 0.5) * n;
    float id = floor(at), h = hash(vec2(id, float(l) + seed));
    float side = abs(fract(at) - 0.5) * 6.28318 * r / n;
    float head = fract(h * 7.0 + time * (0.05 + 0.07 * h)) * 1.9;
    float along = smoothstep(head - 0.55, head, r) * smoothstep(head + 0.03, head, r);
    v += along * exp(-pow(side / (0.006 + 0.014 * r), 2.0)) * step(0.55, h) * 1.3;
  }
  return v * smoothstep(0.04, 0.3, r) + 0.14 * exp(-r * 2.2);
}
float horizon(vec2 p) {
  float r = 1.5 * reach;
  vec2 c = a + normalize(a) * r;
  float d = length(p - c) - r;
  float edge = exp(-abs(d) * 9.0) * 0.45;
  vec2 q = (p - c) * 2.1 + vec2(time * 0.06, seed);
  float land = smoothstep(0.46, 0.78, clouds(q * 1.3));
  return edge + step(d, 0.0) * land * 1.15 * smoothstep(0.0, -0.12, d) * exp(d * 0.5);
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * size) / min(size.x, size.y);
  p.y = -p.y;
  float v = kind == 0 ? max(pulse(p, a, seed), pulse(p, b, seed + 2.0)) : kind == 1 ? ribbon(p) : kind == 2 ? rays(p) : horizon(p);
  vec2 far = max(quiet.xy - p, p - quiet.zw);
  v *= mix(0.1, 1.0, smoothstep(-0.02, 0.2, length(max(far, 0.0))));
  v = clamp(v, 0.0, 0.999) * 5.0;
  vec3 c = ramp[0];
  for (int i = 0; i < 5; i++) c = mix(c, ramp[i + 1], smoothstep(0.0, 1.0, clamp(v - float(i), 0.0, 1.0)));
  c += (hash(gl_FragCoord.xy + fract(time)) - 0.5) * 0.022; // a little grain, so the dark tones have no steps
  gl_FragColor = vec4(c, 1.0);
}`;

const glowRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
let glowGpu; // undefined: not tried yet, null: not available
function glowStart() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = GLOW_MAX;
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: false, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'],
    [gl.FRAGMENT_SHADER, GLOW_SHADER],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'at');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  canvas.addEventListener('webglcontextlost', () => (glowGpu = undefined));
  const spots = {};
  return { canvas, gl, spot: (name) => (spots[name] ??= gl.getUniformLocation(program, name)) };
}

// Paints a background in a rectangle. `from` and `to` are the points of the light, from 0 to 1 in each direction (they
// can be outside); `reach` is how far it gets
// and `quiet` a rectangle (left, top, right, bottom) that stays dark.
function glow(
  g,
  { kind = 'pulse', ramp = 'violet', from = [0.5, -0.1], to = [0.5, 1.1], reach = 1, seed = 0, quiet = [9, 9, 9, 9] },
  x,
  y,
  w,
  h,
  time,
) {
  if (glowGpu === undefined) glowGpu = glowStart();
  const colors = GLOW_RAMPS[ramp];
  if (!glowGpu) {
    g.fillStyle = colors[0];
    g.fillRect(x, y, w, h);
    return;
  }
  const { canvas, gl, spot } = glowGpu;
  const scale = Math.min(0.6, GLOW_MAX / Math.max(w, h)); // it has no fine detail
  const vw = Math.max(2, Math.round(w * scale));
  const vh = Math.max(2, Math.round(h * scale));
  const least = Math.min(w, h);
  const point = ([px, py]) => [((px - 0.5) * w) / least, ((py - 0.5) * h) / least];
  gl.viewport(0, 0, vw, vh);
  gl.uniform2f(spot('size'), vw, vh);
  gl.uniform1f(spot('time'), time);
  gl.uniform1f(spot('seed'), seed);
  gl.uniform1f(spot('reach'), reach);
  gl.uniform1i(spot('kind'), GLOW_KINDS[kind]);
  gl.uniform2f(spot('a'), ...point(from));
  gl.uniform2f(spot('b'), ...point(to));
  gl.uniform4f(spot('quiet'), ...point(quiet.slice(0, 2)), ...point(quiet.slice(2)));
  gl.uniform3fv(spot('ramp'), colors.flatMap(glowRgb));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, GLOW_MAX - vh, vw, vh, x, y, w, h);
}
