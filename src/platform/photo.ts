import {
  ACESFilmicToneMapping, AgXToneMapping, CineonToneMapping, LinearToneMapping, Mesh, NeutralToneMapping, OrthographicCamera, PlaneGeometry, ReinhardToneMapping, Scene, ShaderMaterial, UnsignedByteType, type WebGLRenderer, WebGLRenderTarget,
} from 'three'

/** three's own names for what it does to a picture on its way to the screen. */
const MAPPED: Readonly<Record<number, string>> = {
  [LinearToneMapping]: 'Linear', [ReinhardToneMapping]: 'Reinhard', [CineonToneMapping]: 'Cineon', [ACESFilmicToneMapping]: 'ACESFilmic', [AgXToneMapping]: 'AgX', [NeutralToneMapping]: 'Neutral',
}

/** A picture taken through a lens as a JPEG, looking as it does on the board. */
export async function developPhoto(gl: WebGLRenderer, film: WebGLRenderTarget, mapped: boolean): Promise<Blob> {
  const { width, height } = film, how = mapped ? MAPPED[gl.toneMapping] : undefined
  const material = new ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { uFilm: { value: film.texture }, toneMappingExposure: { value: gl.toneMappingExposure } },
    // Upside down, as pictures begin with their top row.
    vertexShader: 'varying vec2 vAt; void main() { vAt = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vAt; uniform sampler2D uFilm;
      ${how ? '#include <tonemapping_pars_fragment>' : ''}
      void main() { vec3 c = texture2D(uFilm, vAt).rgb; ${how ? `c = ${how}ToneMapping(c);` : ''} gl_FragColor = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)); }`,
  })
  const paper = new WebGLRenderTarget(width, height, { type: UnsignedByteType, depthBuffer: false }), sheet = new Mesh(new PlaneGeometry(2, 2), material), scene = new Scene()
  sheet.frustumCulled = false
  scene.add(sheet)
  const before = gl.getRenderTarget(), xr = gl.xr.enabled, shadows = gl.shadowMap.autoUpdate, dots = new Uint8Array(width * height * 4)
  gl.xr.enabled = false; gl.shadowMap.autoUpdate = false
  gl.setRenderTarget(paper)
  gl.render(scene, new OrthographicCamera())
  gl.setRenderTarget(before)
  gl.xr.enabled = xr; gl.shadowMap.autoUpdate = shadows
  try { await gl.readRenderTargetPixelsAsync(paper, 0, 0, width, height, dots) } finally { paper.dispose(); material.dispose(); sheet.geometry.dispose() }
  const canvas = new OffscreenCanvas(width, height), pen = canvas.getContext('2d')
  if (!pen) throw new Error('no 2d canvas')
  pen.putImageData(new ImageData(new Uint8ClampedArray(dots.buffer), width, height), 0, 0)
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.93 })
}

/** The same picture so many dots wide, in no more than so many bytes. */
export async function fitPhoto(picture: Blob, wide: number, most: number): Promise<Uint8Array<ArrayBuffer>> {
  const image = await createImageBitmap(picture), width = Math.min(wide, image.width), canvas = new OffscreenCanvas(width, Math.round(width * image.height / image.width)), pen = canvas.getContext('2d')
  if (!pen) throw new Error('no 2d canvas')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  for (let quality = 0.9; quality > 0.1; quality -= 0.08) {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    if (blob.size <= most) return new Uint8Array(await blob.arrayBuffer())
  }
  throw new Error('picture does not get small enough')
}

/** Into the player's own device, and nowhere else: a phone asks where to, everything else downloads it. */
export async function keepPhoto(picture: Blob, name: string, touch: boolean): Promise<void> {
  const file = new File([picture], name, { type: picture.type })
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return } catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return }
  }
  const link = document.createElement('a'), url = URL.createObjectURL(file)
  link.href = url; link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
