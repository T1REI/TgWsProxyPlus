const vertex = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
uniform float phase;
out vec4 ink;

void main() {
  vec2 cell = floor(gl_FragCoord.xy / 6.0);
  vec2 pixel = floor(mod(gl_FragCoord.xy, 6.0)) - 2.0;
  float along = (cell.x + 0.5) / 50.0;
  float envelope = sin(along * 3.141593);
  float crest = sin(13.0 * along - phase) * (2.6 + cos(phase * 0.7));
  float echo = cos(16.0 * along + phase * 0.63) * 2.8;
  float row = cell.y - 4.0;
  float distanceToLine = min(abs(row - envelope * crest), abs(row - envelope * echo) + 0.35);
  float tone = exp(-distanceToLine * 1.1) * smoothstep(0.0, 0.35, envelope);
  vec2 edge = abs(pixel);
  bool dot = pixel == vec2(0.0, -1.0);
  bool colon = edge == vec2(0.0, 1.0);
  bool cross = min(edge.x, edge.y) == 0.0;
  bool hash = edge.x == 1.0 || edge.y == 1.0;
  bool stroke = tone > 0.78 ? hash : tone > 0.48 ? cross : tone > 0.24 ? colon : dot;
  float alpha = stroke && max(edge.x, edge.y) <= 2.0 ? smoothstep(0.035, 0.48, tone) : 0.0;
  ink = vec4(vec3(alpha), alpha);
}`;

export function drawSignal(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl || gl.isContextLost()) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const phase = gl.getUniformLocation(program, "phase");
  const paint = () => {
    gl.uniform1f(phase, performance.now() * 0.00085);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  paint();
  const timer = window.setInterval(paint, 80);
  return () => {
    clearInterval(timer);
    gl.useProgram(null);
    gl.deleteProgram(program);
  };
}
