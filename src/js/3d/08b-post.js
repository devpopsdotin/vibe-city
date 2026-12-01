// ============================================================================
// Post-processing: the scene renders into an MSAA target, glowing parts are
// blurred at ¼ and ⅛ resolution for bloom, and one composite pass adds
// chromatic aberration, screentone, scanlines, grain, vignette and glitch.
// ============================================================================
function createPost(renderer) {
  const base = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, stencilBuffer: false };
  let main;
  if (renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget) {
    main = new THREE.WebGLMultisampleRenderTarget(4, 4, Object.assign({ depthBuffer: true }, base));
    main.samples = 4;
  } else main = new THREE.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: true }, base));
  const mk = () => new THREE.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: false }, base));
  const a1 = mk(), b1 = mk(), a2 = mk(), b2 = mk();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(quad);
  const mat = (fs, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: fs, depthTest: false, depthWrite: false });
  const bright = mat(BRIGHT_FS, { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.62 } });
  const blur = mat(BLUR_FS, { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } });
  const comp = mat(COMP_FS, {
    tScene: { value: main.texture }, tB1: { value: a1.texture }, tB2: { value: a2.texture },
    uTime: { value: 0 }, uGlitch: { value: 0 }, uBloom: { value: 0.9 }, uPx: { value: 1 }, uAberr: { value: 0.006 }, uTone: { value: 0.7 }, uClean: { value: 0 },
  });
  let W = 4, H = 4;
  const P = { uniforms: comp.uniforms, threshold: 0.62 };
  function pass(m, target) { quad.material = m; renderer.setRenderTarget(target); renderer.render(sc, cam); }
  P.setSize = (w, h, px) => {
    W = Math.max(8, Math.round(w * px)); H = Math.max(8, Math.round(h * px));
    main.setSize(W, H);
    a1.setSize(Math.max(2, W >> 2), Math.max(2, H >> 2)); b1.setSize(Math.max(2, W >> 2), Math.max(2, H >> 2));
    a2.setSize(Math.max(2, W >> 3), Math.max(2, H >> 3)); b2.setSize(Math.max(2, W >> 3), Math.max(2, H >> 3));
    comp.uniforms.uPx.value = px;
  };
  P.render = (scene, camera) => {
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);
    const w1 = Math.max(2, W >> 2), h1 = Math.max(2, H >> 2), w2 = Math.max(2, W >> 3), h2 = Math.max(2, H >> 3);
    bright.uniforms.tDiffuse.value = main.texture; bright.uniforms.uTexel.value.set(1 / W, 1 / H); bright.uniforms.uThreshold.value = P.threshold;
    pass(bright, a1);
    blur.uniforms.tDiffuse.value = a1.texture; blur.uniforms.uDir.value.set(1 / w1, 0); pass(blur, b1);
    blur.uniforms.tDiffuse.value = b1.texture; blur.uniforms.uDir.value.set(0, 1 / h1); pass(blur, a1);
    bright.uniforms.tDiffuse.value = a1.texture; bright.uniforms.uTexel.value.set(0.5 / w1, 0.5 / h1); bright.uniforms.uThreshold.value = -1;
    pass(bright, a2);
    blur.uniforms.tDiffuse.value = a2.texture; blur.uniforms.uDir.value.set(1 / w2, 0); pass(blur, b2);
    blur.uniforms.tDiffuse.value = b2.texture; blur.uniforms.uDir.value.set(0, 1 / h2); pass(blur, a2);
    pass(comp, null);
  };
  return P;
}
