import fragment from "./bunny.frag?raw";

const vertex = `
attribute vec2 position;
varying vec2 uv;
void main(){
  uv=position*.5;
  gl_Position=vec4(position,0.,1.);
}`;

export function bunnyModel(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { antialias: false, depth: false });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return;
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
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const pos = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const time = gl.getUniformLocation(program, "time");
  const pose = gl.getUniformLocation(program, "pose");
  const blink = gl.getUniformLocation(program, "blink");
  const twitch = gl.getUniformLocation(program, "twitch");
  const cuddle = gl.getUniformLocation(program, "cuddle");
  const jump = gl.getUniformLocation(program, "jump");
  return {
    draw(
      seconds: number,
      style: string,
      closed: number,
      airborne: number,
      left = 0,
      right = 0,
      affection = 0,
    ) {
      gl.uniform2f(twitch, left, right);
      gl.uniform1f(time, seconds);
      gl.uniform1i(pose, style === "Sleeping" ? 1 : style === "Waving" ? 2 : 0);
      gl.uniform1f(blink, closed);
      gl.uniform1f(jump, airborne);
      gl.uniform1f(cuddle, affection);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
