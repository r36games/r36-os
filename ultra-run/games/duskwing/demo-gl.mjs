// Neither is a small worked example of raw WebGL2 kept inside the console's budget.
// This is the demo game's whole drawing layer: programs, vertex arrays, a 4x4 matrix kit and a draw counter.
// It runs unchanged in a desktop browser and in ultra-run. Nothing here allocates while the game is being played.

export const stats = {calls: 0, tris: 0, frames: 0};

export function program(gl, vs, fs, attribs, uniforms) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;\n' + fs));
  attribs.forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program: ' + gl.getProgramInfoLog(p));
  const u = {};
  for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
  return {p, u};
}

// A vertex array. layout: [[attribute index, size, type, normalized, offset, divisor?], ...] per buffer.
export function mesh(gl, buffers) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const made = [];
  for (const b of buffers) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, b.data, b.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    for (const [index, size, type, norm, offset, divisor] of b.layout) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, type, !!norm, b.stride, offset);
      if (divisor) gl.vertexAttribDivisor(index, divisor);
    }
    made.push(buf);
  }
  gl.bindVertexArray(null);
  return {vao, buffers: made};
}

// Every draw goes through these two so the game can report draw calls and triangles a frame.
export function draw(gl, m, first, count) {
  gl.bindVertexArray(m.vao);
  gl.drawArrays(gl.TRIANGLES, first, count);
  stats.calls++; stats.tris += count / 3;
}
export function drawInstanced(gl, m, count, instances) {
  gl.bindVertexArray(m.vao);
  gl.drawArraysInstanced(gl.TRIANGLES, 0, count, instances);
  stats.calls++; stats.tris += count / 3 * instances;
}

// ---- 4x4 matrices, column-major, written into arrays made once ----
export const mat4 = () => new Float32Array(16);

export function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  out.fill(0);
  out[0] = f / aspect; out[5] = f; out[10] = (far + near) / (near - far); out[11] = -1; out[14] = 2 * far * near / (near - far);
  return out;
}

// The camera: eye, the point looked at, and a roll in radians. Also fills right/up/fwd (3 numbers each) for the sky.
export function lookAt(out, ex, ey, ez, tx, ty, tz, roll, right, up, fwd) {
  let fx = tx - ex, fy = ty - ey, fz = tz - ez;
  let l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l;
  let rx = -fz, ry = 0, rz = fx;                         /* forward x world up (0,1,0) */
  l = 1 / Math.hypot(rx, rz); rx *= l; rz *= l;
  let ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
  const c = Math.cos(roll), s = Math.sin(roll);
  const ax = rx * c + ux * s, ay = ry * c + uy * s, az = rz * c + uz * s;
  ux = ux * c - rx * s; uy = uy * c - ry * s; uz = uz * c - rz * s;
  rx = ax; ry = ay; rz = az;
  out[0] = rx; out[4] = ry; out[8] = rz; out[12] = -(rx * ex + ry * ey + rz * ez);
  out[1] = ux; out[5] = uy; out[9] = uz; out[13] = -(ux * ex + uy * ey + uz * ez);
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = fx * ex + fy * ey + fz * ez;
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  right[0] = rx; right[1] = ry; right[2] = rz; up[0] = ux; up[1] = uy; up[2] = uz; fwd[0] = fx; fwd[1] = fy; fwd[2] = fz;
  return out;
}

export function multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

// A model matrix: place at x,y,z, then yaw (about y), pitch (about x) and roll (about z).
export function place(out, x, y, z, yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  out[0] = cy * cr + sy * sp * sr; out[1] = cp * sr; out[2] = -sy * cr + cy * sp * sr; out[3] = 0;
  out[4] = -cy * sr + sy * sp * cr; out[5] = cp * cr; out[6] = sy * sr + cy * sp * cr; out[7] = 0;
  out[8] = sy * cp; out[9] = -sp; out[10] = cy * cp; out[11] = 0;
  out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
  return out;
}
