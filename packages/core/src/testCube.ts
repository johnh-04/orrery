import * as THREE from 'three';

/** Stage-1 check: proves WebGL2 + the wrapper work on each platform. Open with ?test-cube */
export function startTestCube(canvas: HTMLCanvasElement): void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 4;
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), new THREE.MeshNormalMaterial());
  scene.add(cube);
  const resize = () => {
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  document.querySelector('.loading')?.classList.add('done');
  renderer.setAnimationLoop((t) => {
    cube.rotation.set(t / 1300, t / 900, 0);
    renderer.render(scene, camera);
  });
}
