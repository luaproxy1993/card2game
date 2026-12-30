/** Side-by-side packed alpha renderer ported from hub-v0.9.1 play.js createPackedAlpha. */

export interface PackedAlphaRenderer {
  draw(video: HTMLVideoElement): boolean;
  dispose(): void;
}

export function createPackedAlpha(canvas: HTMLCanvasElement): PackedAlphaRenderer | null {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  const vsSrc =
    'attribute vec2 a_pos; varying vec2 v_uv; void main(){ v_uv=vec2((a_pos.x+1.0)*0.5,(1.0-a_pos.y)*0.5); gl_Position=vec4(a_pos,0.0,1.0);}';
  const fsSrc =
    'precision mediump float; uniform sampler2D u_tex; varying vec2 v_uv; void main(){ float x=clamp(v_uv.x*0.5,0.0005,0.4995); vec3 rgb=texture2D(u_tex,vec2(x,v_uv.y)).rgb; float mask=texture2D(u_tex,vec2(0.5+x,v_uv.y)).r; float a=smoothstep(0.012,0.985,mask); gl_FragColor=vec4(rgb*a,a);}';
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const prog = gl.createProgram();
  if (!prog) return null;
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.clearColor(0, 0, 0, 0);
  return {
    draw(video: HTMLVideoElement) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return false;
      const half = Math.floor(vw / 2);
      if (canvas.width !== half || canvas.height !== vh) {
        canvas.width = half;
        canvas.height = vh;
        gl.viewport(0, 0, half, vh);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return true;
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export interface BustBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
  faceX: number;
  aspect: number;
}

function opaqueBounds(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  sw: number,
  sh: number
): Omit<BustBounds, 'aspect'> | null {
  const w = 240;
  const h = Math.max(1, Math.round((240 * sh) / sw));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  draw(ctx, w, h);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
  let top = -1;
  let bottom = -1;
  let left = w;
  let right = -1;
  const rows: Array<[number, number, number]> = [];
  for (let y = 0; y < h; y++) {
    let rl = -1;
    let rr = -1;
    let cnt = 0;
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 24) {
        if (rl < 0) rl = x;
        rr = x;
        cnt++;
      }
    }
    rows.push([rl, rr, cnt]);
    if (cnt >= 2) {
      if (top < 0) top = y;
      bottom = y;
      if (rl < left) left = rl;
      if (rr > right) right = rr;
    }
  }
  if (top < 0 || right < 0) return null;
  const figH = bottom - top + 1;
  const centres: number[] = [];
  for (let y = top + Math.round(figH * 0.06); y <= top + Math.round(figH * 0.24) && y <= bottom; y++) {
    const [rl, rr, cnt] = rows[y];
    if (cnt >= 2) centres.push((rl + rr) / 2);
  }
  centres.sort((a, b) => a - b);
  const faceX = centres.length ? centres[Math.floor(centres.length / 2)] / w : (left + right) / 2 / w;
  return { top: top / h, bottom: (bottom + 1) / h, left: left / w, right: (right + 1) / w, faceX };
}

export function measureStillBust(img: HTMLImageElement): BustBounds | null {
  if (!img.naturalWidth || !img.naturalHeight) return null;
  const b = opaqueBounds((ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), img.naturalWidth, img.naturalHeight);
  if (!b) return null;
  return { ...b, aspect: img.naturalWidth / img.naturalHeight };
}

export function measureSbsBust(video: HTMLVideoElement): BustBounds | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const half = Math.floor(vw / 2);
  let b: Omit<BustBounds, 'aspect'> | null = null;
  try {
    b = opaqueBounds((ctx, w, h) => {
      ctx.drawImage(video, half, 0, half, vh, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i + 3] = d[i];
        d[i] = d[i + 1] = d[i + 2] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }, half, vh);
  } catch {
    b = null;
  }
  if (!b) return null;
  return { ...b, aspect: half / vh };
}

const BUST_FILL = 0.88;

export function frameBustElements(
  stage: HTMLElement,
  targets: Array<HTMLElement | null>,
  measure: BustBounds | null
) {
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  if (!sw || !sh) return;
  const m = measure || { top: 0.05, bottom: 1, left: 0.3, right: 0.7, faceX: 0.5, aspect: 16 / 9 };
  const contentH = Math.max(0.2, m.bottom - m.top);
  let imgH = (BUST_FILL * sh) / contentH;
  let imgW = imgH * m.aspect;

  // Allow shoulders/cloaks to breathe slightly (up to 1.18 * sw) for mobile stage pan layout
  const figFrac = Math.max(0.05, m.right - m.left);
  const maxFig = sw * 1.18;
  if (figFrac * imgW > maxFig) {
    const k = maxFig / (figFrac * imgW);
    imgW *= k;
    imgH *= k;
  }

  // Ensure the bust is tall enough that its torso reaches into the lower reading gradient (>= 68% H)
  const minVisualH = sh * 0.64;
  if (contentH * imgH < minVisualH) {
    const k = minVisualH / (contentH * imgH);
    imgW *= k;
    imgH *= k;
  }

  const cx = m.faceX;
  let left = sw / 2 - cx * imgW;
  const figL = left + m.left * imgW;
  const figR = left + m.right * imgW;
  if (figR - figL <= sw) {
    if (figL < 0) left -= figL;
    else if (figR > sw) left -= figR - sw;
  }

  // Anchor top of head around 10% H (just below the 3-item top bar + star),
  // matching the mobile stage pan layout (#actor top: 9%, height: 99%).
  const headTarget = sh * 0.1;
  let top = headTarget - m.top * imgH;
  // Never let the bottom edge of the torso float above the 64% gradient line
  const bottomEdge = top + m.bottom * imgH;
  if (bottomEdge < sh * 0.68) {
    top += sh * 0.68 - bottomEdge;
  }
  // Never clip the top of the head under the top bar
  if (top + m.top * imgH < sh * 0.075) {
    top = sh * 0.075 - m.top * imgH;
  }

  for (const el of targets) {
    if (!el) continue;
    el.classList.add('bust-framed');
    el.style.left = left.toFixed(1) + 'px';
    el.style.top = top.toFixed(1) + 'px';
    el.style.width = imgW.toFixed(1) + 'px';
    el.style.height = imgH.toFixed(1) + 'px';
  }
}
