import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  EdgesGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import {
  enclose,
  floorThickness,
  levelHeight,
  openSides,
  planBounds,
  wallSegments,
} from './geometry'
import type { HeatTile } from './heatmap'
import type { Floor, Point } from './types'

export interface Level {
  floor: Floor
  heat: HeatTile[]
  spots: Point[]
  router?: Point | undefined
  labels: (Point & { name: string; value: string })[]
}

export interface HomeScene {
  /** `spread` is the extra gap between two levels, in metres. */
  update: (levels: Level[], spread: number, dark: boolean) => void
  dispose: () => void
}

const WALL_THICKNESS_M = 0.1
const GROUND_SLAB_M = 0.12
const ROUTER_SPOT_M = 0.3
const ROUTER_POLE_M = 0.8
const ROUTER_POLE_RADIUS_M = 0.04
const SPOT_RADIUS_M = 0.1
const FIELD_OF_VIEW = 40
const VIEW_DIRECTION = new Vector3(0.55, 0.6, 0.9).normalize()
/** Room left around the home for the labels. */
const FRAMING = 1.08

const COLOURS = {
  light: { ink: '#191919', slab: '#e4e4e4' },
  dark: { ink: '#eef1f6', slab: '#3b434e' },
}

function release(object: Object3D) {
  object.traverse((child) => {
    if (child instanceof CSS2DObject) child.element.remove()
    if (child instanceof Mesh || child instanceof LineSegments) {
      child.geometry.dispose()
      const material = child.material as Material & { map?: CanvasTexture | null }
      material.map?.dispose()
      material.dispose()
    }
  })
}

function buildLabel(name: string, value: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = 'scene-label'
  element.append(name)
  if (value) {
    const strong = document.createElement('strong')
    strong.textContent = value
    element.append(strong)
  }
  return new CSS2DObject(element)
}

/** Drawn over everything else, so that no wall or upper level hides the router. */
function buildRouter(colour: string, pin: HTMLElement): Group {
  const material = () =>
    new MeshBasicMaterial({ color: colour, depthTest: false, transparent: true })
  const spot = new Mesh(new CircleGeometry(ROUTER_SPOT_M, 32), material())
  spot.rotation.x = -Math.PI / 2
  const pole = new Mesh(
    new CylinderGeometry(ROUTER_POLE_RADIUS_M, ROUTER_POLE_RADIUS_M, ROUTER_POLE_M),
    material(),
  )
  pole.position.y = ROUTER_POLE_M / 2
  const label = new CSS2DObject(pin)
  label.center.set(0.5, 1)
  label.position.y = ROUTER_POLE_M
  const group = new Group().add(spot, pole, label)
  group.traverse((child) => (child.renderOrder = 1))
  return group
}

function buildLevel(level: Level, slabM: number, dark: boolean, routerPin: HTMLElement): Group {
  const { floor, heat, spots, router, labels } = level
  const colours = COLOURS[dark ? 'dark' : 'light']
  const height = levelHeight(floor)
  const group = new Group()

  const add = (object: Object3D, x: number, y: number, z: number) => {
    object.position.set(x, y, z)
    group.add(object)
  }
  const areas = floor.rooms.length ? floor.rooms : [{ x: 0, y: 0, w: floor.width, h: floor.height }]

  for (const { x, y, w, h } of areas) {
    const box = new BoxGeometry(w, slabM, h)
    const slab = new Mesh(box, new MeshBasicMaterial({ color: colours.slab }))
    slab.add(
      new LineSegments(
        new EdgesGeometry(box),
        new LineBasicMaterial({ color: colours.ink, transparent: true, opacity: 0.35 }),
      ),
    )
    add(slab, x + w / 2, -slabM / 2, y + h / 2)
  }

  for (const { x, y, w, h, canvas } of heat) {
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    const surface = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ map, transparent: true }),
    )
    surface.rotation.x = -Math.PI / 2
    add(surface, x + w / 2, 0.01, y + h / 2)
  }

  for (const { from, to } of wallSegments(floor.rooms, openSides(floor))) {
    const box = new BoxGeometry(
      to.x - from.x + WALL_THICKNESS_M,
      height,
      to.y - from.y + WALL_THICKNESS_M,
    )
    const wall = new Mesh(
      box,
      new MeshBasicMaterial({
        color: colours.ink,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
      }),
    )
    const edges = new LineSegments(
      new EdgesGeometry(box),
      new LineBasicMaterial({ color: colours.ink, transparent: true, opacity: 0.35 }),
    )
    wall.add(edges)
    add(wall, (from.x + to.x) / 2, height / 2, (from.y + to.y) / 2)
  }

  for (const spot of spots) {
    const ball = new Mesh(
      new SphereGeometry(SPOT_RADIUS_M, 16, 12),
      new MeshBasicMaterial({ color: colours.ink }),
    )
    add(ball, spot.x, SPOT_RADIUS_M, spot.y)
  }

  if (router) {
    add(buildRouter(colours.ink, routerPin), router.x, 0, router.y)
  }

  for (const label of labels) add(buildLabel(label.name, label.value), label.x, 0.2, label.y)
  return group
}

/** How far from its centre the camera must be to show a whole box of this size. */
function fitDistance(size: Vector3, aspect: number): number {
  const right = new Vector3(0, 1, 0).cross(VIEW_DIRECTION).normalize()
  const up = VIEW_DIRECTION.clone().cross(right)
  const slope = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  const signs = [-0.5, 0.5]
  const corners = signs.flatMap((x) =>
    signs.flatMap((y) => signs.map((z) => new Vector3(x, y, z).multiply(size))),
  )
  return Math.max(
    ...corners.map((corner) => {
      const across = Math.abs(corner.dot(right)) / (slope * aspect)
      const along = Math.abs(corner.dot(up)) / slope
      return corner.dot(VIEW_DIRECTION) + Math.max(across, along)
    }),
  )
}

export function createHomeScene(host: HTMLElement, routerPin: HTMLElement): HomeScene {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const overlay = new CSS2DRenderer()
  overlay.domElement.className = 'scene-overlay'
  host.append(renderer.domElement, overlay.domElement)

  const scene = new Scene()
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 1000)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  let home: Group | undefined
  let framedSize = ''

  const render = () => {
    renderer.render(scene, camera)
    overlay.render(scene, camera)
  }
  controls.addEventListener('change', render)

  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = host
    if (!width || !height) return
    renderer.setSize(width, height)
    overlay.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    render()
  })
  resize.observe(host)

  /** Keeps the current point of view unless the home itself changed size. */
  function aim(size: Vector3) {
    const target = size.clone().multiplyScalar(0.5)
    const footprint = `${size.x}/${size.z}`
    if (footprint === framedSize) {
      camera.position.add(target.clone().sub(controls.target))
    } else {
      const aspect = (host.clientWidth || 1) / (host.clientHeight || 1)
      const reach = fitDistance(size, aspect) * FRAMING
      camera.position.copy(target).addScaledVector(VIEW_DIRECTION, reach)
      controls.maxDistance = reach * 3
      framedSize = footprint
    }
    controls.target.copy(target)
    controls.update()
  }

  return {
    update(levels, spread, dark) {
      if (home) {
        scene.remove(home)
        release(home)
      }
      home = new Group()
      const bounds = enclose(levels.map(({ floor }) => planBounds(floor)))
      home.position.set(-bounds.x, 0, -bounds.y)
      const size = new Vector3(bounds.w, 0, bounds.h)
      let elevation = 0
      for (const [i, level] of levels.entries()) {
        const slab = i === 0 ? GROUND_SLAB_M : floorThickness(level.floor)
        if (i > 0) elevation += slab
        const group = buildLevel(level, slab, dark, routerPin)
        group.position.y = elevation
        home.add(group)
        size.y = elevation + levelHeight(level.floor)
        elevation = size.y + spread
      }
      scene.add(home)
      aim(size)
      render()
    },
    dispose() {
      resize.disconnect()
      controls.dispose()
      if (home) release(home)
      renderer.dispose()
      renderer.domElement.remove()
      overlay.domElement.remove()
    },
  }
}
