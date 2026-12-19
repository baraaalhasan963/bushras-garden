import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { rng, heightAt } from '../world/terrain'
import { tod, reel, DUR, CODE } from './tod'
import { camPose, afterAngle } from './Reel'

const GHOSTS = 5                   // trail copies: each firefly leaves a short light streak while it flies (TouchDesigner feedback look)
const FACE_T = 18.2                // after the words are written, her face appears in fireflies above them
const WORD_DROP = 0.8              // metres the words sink once the face appears above them
const FACE_UP = 0.95               // metres the face sits above the words
const FACE_W = 1.75                // face width in metres
const MAX_TEXT = 9000, MAX_FACE = 9000, HEART_PTS = 64
// small hearts around the words: [right, up, depth (m from the camera), size (m), order]
const HEARTS = [[-1.25, 2.9, 6.6, 0.3, 0], [0.55, 3.55, 7.4, 0.32, 1], [-1.55, 0.55, 6.2, 0.24, 2], [1.5, 0.75, 6.6, 0.26, 3],
  [0.15, 3.9, 8.2, 0.24, 4], [-0.6, 0.0, 5.6, 0.19, 5], [0.9, 0.1, 5.9, 0.2, 6], [-2.0, 1.9, 7.8, 0.22, 7]]

/** at night the fireflies gather: small glowing hearts float up, then the words "for you" are written in the air */
export default function FireflyHearts({ text = 'For You, Bushra' }) {
  const { points, geo } = useMemo(() => {
    const N = (MAX_TEXT + MAX_FACE + HEARTS.length * HEART_PTS) * GHOSTS
    const g = new THREE.BufferGeometry()
    for (const [name, size] of [['position', 3], ['aCenter', 3], ['aOff', 3], ['aCol', 3], ['aS', 4], ['aTime', 3]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(N * size), size))
    g.setDrawRange(0, 0)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uNight: tod.uNight, uPx: { value: Math.min(window.devicePixelRatio, 2) }, uR: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() }, uTheta: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uT, uNight, uPx, uTheta; uniform vec3 uR, uC;
        attribute vec3 aCenter, aOff, aCol, aTime; attribute vec4 aS;   // aS: seeds xyz, w = 0 words / 1 heart / 2 face ;  aTime: gather start, rise start (hearts) or word drop start, ghost index
        varying float vA; varying vec3 vCol; varying float vFace;
        float hash3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        vec3 rotY(vec3 v, float th){ return vec3(v.x * cos(th) + v.z * sin(th), v.y, -v.x * sin(th) + v.z * cos(th)); }
        vec3 at(float t){
          vec3 s = aS.xyz;
          vec3 wander = position + vec3(sin(t * (0.3 + s.x * 0.4) + s.y * 40.0) * 0.6, sin(t * (0.5 + s.z * 0.5) + s.x * 20.0) * 0.25, cos(t * (0.35 + s.y * 0.3) + s.z * 30.0) * 0.6);
          bool isH = aS.w > 0.5 && aS.w < 1.5;    // a heart
          bool isW = aS.w < 0.5;                 // a word of "For You, Bushra"
          // a heart is born again every P seconds, so hearts keep rising forever (all its points share one cycle)
          float hs = isH ? hash3(aCenter) : 0.0;
          float P = 7.0 + hs * 4.0;
          float base = aTime.y - 2.2, age = max(0.0, t - base);
          float cyc = isH ? floor(age / P) : 0.0;
          float tl = isH ? base + mod(age, P) : t;
          float g = smoothstep(0.0, 1.0, (tl - aTime.x) / (1.5 + s.y * 0.6));
          float pulse = 1.0 + 0.07 * sin(tl * 3.4 + aS.w * aTime.y) * (isH ? 1.0 : 0.0);
          // words, face and hearts turn around uC with the camera so they stay readable while it circles
          vec3 rel = aCenter - uC + aOff * pulse;
          // every new heart rises from a slightly different spot
          rel += uR * (isH ? (fract(sin(cyc * 12.9898 + hs * 78.233) * 43758.5453) - 0.5) * 4.0 : 0.0);
          vec3 tgt = uC + rotY(rel, uTheta) + vec3(0.0, 1.0, 0.0) * max(0.0, tl - aTime.y) * 0.16 * (isH ? 1.0 : 0.0)
                   + vec3(sin(tl * 2.1 + s.x * 50.0), sin(tl * 1.7 + s.y * 50.0), 0.0) * 0.008;
          // the words sink a little while her face appears above them
          tgt -= vec3(0.0, 1.0, 0.0) * ${WORD_DROP} * smoothstep(0.0, 1.0, (t - aTime.y) / 1.9) * (isW ? 1.0 : 0.0);
          // the flight curls through the air on the way to its place
          float a = s.z * 6.2832 + g * 4.0;
          vec3 curl = (uR * cos(a) + vec3(0.0, 1.0, 0.0) * sin(a)) * sin(g * 3.1416) * (0.5 + s.x * 0.6);
          return mix(wander, tgt, g) + curl;
        }
        void main(){
          float k = aTime.z;                               // 0 = the firefly itself, 1.. = its trail
          float t = uT - k * 0.035;
          vec4 mv = viewMatrix * vec4(at(t), 1.0);
          bool isH = aS.w > 0.5 && aS.w < 1.5;
          bool isF = aS.w > 1.5;
          float hs = isH ? hash3(aCenter) : 0.0;
          float P = 7.0 + hs * 4.0;
          float age = max(0.0, uT - (aTime.y - 2.2));
          float tl = isH ? aTime.y - 2.2 + mod(age, P) : uT;
          float g = smoothstep(0.0, 1.0, (tl - aTime.x) / 1.6);
          float flying = sin(g * 3.1416);
          float heartFade = isH ? 1.0 - smoothstep(P * 0.72, P, mod(age, P)) : 1.0;   // gone before it is born again
          float blink = mix(pow(max(0.0, sin(uT * (1.3 + aS.x * 1.5) + aS.z * 60.0)), 3.0), 0.82 + 0.18 * sin(uT * 4.0 + aS.x * 30.0), g);
          float wake = smoothstep(0.3 + aS.y * 0.4, 0.55 + aS.y * 0.4, uNight);
          vA = wake * heartFade * (0.12 + 0.88 * blink) * (k < 0.5 ? 1.0 : flying * pow(1.0 - k / ${GHOSTS}.0, 2.0) * 0.7) * smoothstep(0.6, 2.0, -mv.z);
          vCol = isH ? vec3(1.0, 0.52, 0.66) : vec3(1.0, 0.84, 0.48);   // words and face share the same gold
          vFace = isF ? 1.0 : 0.0;
          gl_PointSize = min((k < 0.5 ? 3.4 + (isH ? 0.8 : 0.0) - (isF ? 0.6 : 0.0) : 2.4) * uPx * 5.6 / -mv.z * (1.0 + 0.3 * (1.0 - g)), 9.0 * uPx);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying vec3 vCol; varying float vFace;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d); core *= core;
          gl_FragColor = vec4(vCol * core * vA * (vFace > 0.5 ? 1.2 : 2.6), 1.0);
        }`,
    })
    const o = new THREE.Points(g, m)
    o.frustumCulled = false
    return { points: o, geo: g }
  }, [])

  useEffect(() => {
    let dead = false
    ;(async () => {
      await document.fonts.load('220px "Great Vibes"')
      if (dead) return
      // where the camera ends up: the words hang in the sky in front of it
      const E = new THREE.Vector3(), L = new THREE.Vector3()
      const F = camPose(DUR, E, L)
      const R = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0)
      points.material.uniforms.uR.value.copy(R)
      const C = E.clone().addScaledVector(F, 7).addScaledVector(U, CODE ? 1.5 : 1.75)
      points.material.uniforms.uC.value.copy(C)
      // sample the words from a canvas
      const cv = document.createElement('canvas'); cv.width = 1400; cv.height = 420
      const cx = cv.getContext('2d')
      cx.font = '220px "Great Vibes"'; cx.textAlign = 'center'; cx.textBaseline = 'alphabetic'; cx.fillStyle = '#fff'
      cx.fillText(text, 700, 280)
      const w = cx.measureText(text).width, scale = 2.9 / w
      const img = cx.getImageData(0, 0, cv.width, cv.height).data
      const Rn = rng(2024), pts = []
      for (let y = 0; y < cv.height; y += 3) for (let x = 0; x < cv.width; x += 3) if (img[(y * cv.width + x) * 4 + 3] > 140) pts.push([x + (Rn() - 0.5) * 1.8, y + (Rn() - 0.5) * 1.8])
      while (pts.length > MAX_TEXT) pts.splice(Math.floor(Rn() * pts.length), 1)
      // her face features: fireflies regroup into them after the words (bushra.webp holds the feature lines in its alpha)
      const facePts = { list: [], w: 0, h: 0 }
      try {
        const fi = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = import.meta.env.BASE_URL + 'bushra.webp' })
        if (dead) return
        const fc = document.createElement('canvas'); fc.width = fi.width; fc.height = fi.height
        const fx = fc.getContext('2d'); fx.drawImage(fi, 0, 0)
        const fd = fx.getImageData(0, 0, fc.width, fc.height).data
        for (let y = 0; y < fc.height; y += 2) for (let x = 0; x < fc.width; x += 2) {
          const i = (y * fc.width + x) * 4
          if (fd[i + 3] > 140) facePts.list.push([x, y, fd[i] / 255, fd[i + 1] / 255, fd[i + 2] / 255])
        }
        facePts.w = fc.width; facePts.h = fc.height
      } catch (err) { console.warn('[fireflies] could not load bushra.webp', err) }
      const items = []     // [center, offset, kind, gatherStart, riseStart, colour]
      for (const [x, y] of pts) {
        const off = new THREE.Vector3().addScaledVector(R, (x - 700) * scale).addScaledVector(U, -(y - 215) * scale)
        items.push([C, off, 0, 15.2 + ((x - 700 + w / 2) / w) * 1.9 + Rn() * 0.35, FACE_T + Rn() * 0.8])     // written left to right, then sinks as her face appears
      }
      // her face appears above the words: one firefly per feature point from bushra.webp
      const faceScale = FACE_W / (facePts.w || 366)
      for (const [x, y, cr, cg, cb] of facePts.list) {
        const off = new THREE.Vector3().addScaledVector(R, (x - facePts.w / 2) * faceScale).addScaledVector(U, -(y - facePts.h / 2) * faceScale + FACE_UP)
        items.push([C, off, 2, FACE_T + Rn() * 0.9, 99, [cr, cg, cb]])
      }
      for (const [r, u, d, sz, ord] of HEARTS) {
        const hc = E.clone().addScaledVector(F, d).addScaledVector(R, r).addScaledVector(U, CODE ? u * 0.78 : u)
        const t0 = 13.2 + ord * 0.38
        for (let i = 0; i < HEART_PTS; i++) {
          const a = (i / HEART_PTS) * Math.PI * 2
          const hx = 16 * Math.sin(a) ** 3, hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)
          const off = new THREE.Vector3().addScaledVector(R, (hx / 17) * sz).addScaledVector(U, (hy / 17) * sz)
          items.push([hc, off, 1, t0 + Rn() * 0.5, t0 + 2.2])
        }
      }
      const A = (n) => geo.attributes[n].array
      const P = A('position'), Cn = A('aCenter'), O = A('aOff'), FC = A('aCol'), S = A('aS'), T = A('aTime')
      let v = 0
      for (const [c, off, kind, gs, rs, col] of items) {
        const sx = Rn(), sy = Rn(), sz = Rn()
        // each firefly starts low among the flowers somewhere around the spot it will fly to
        const st = E.clone().addScaledVector(F, 2.5 + Rn() * 10).addScaledVector(R, (Rn() - 0.5) * 11)
        st.y = heightAt(st.x, st.z) + 0.2 + Math.pow(Rn(), 1.6) * 1.8
        const c3 = col || [0, 0, 0]
        for (let k = 0; k < GHOSTS; k++, v++) {
          P.set([st.x, st.y, st.z], v * 3); Cn.set([c.x, c.y, c.z], v * 3); O.set([off.x, off.y, off.z], v * 3)
          FC.set(c3, v * 3)
          S.set([sx, sy, sz, kind], v * 4); T.set([gs, rs, k], v * 3)
        }
      }
      for (const n of ['position', 'aCenter', 'aOff', 'aCol', 'aS', 'aTime']) geo.attributes[n].needsUpdate = true
      geo.setDrawRange(0, v)
      window.__heartsReady = true
    })()
    return () => { dead = true }
  }, [geo, points, text])

  useFrame(() => {
    points.material.uniforms.uT.value = reel.t
    points.material.uniforms.uTheta.value = afterAngle(reel.t)
  })
  return <primitive object={points} />
}
