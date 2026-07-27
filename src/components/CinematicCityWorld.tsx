import { Grid, Line, RoundedBox, useTexture } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import * as THREE from 'three'
import type { DemoScenarioId } from '../adapters/demoWeather'
import type { RiskPoint, RiskState } from '../domain/model'
import type { SandboxQuality } from '../hooks/useSandboxCapability'
import { IndustrySceneAssets } from './IndustrySceneAssets'
import {
  CITY_DISTRICTS,
  CITY_WORLD_SIZE,
  getCityDistrict,
} from './cityWorldModel'
import type { WorldVectorTuple } from './cityWorldModel'

interface CinematicCityWorldProps {
  activeScenarioId: DemoScenarioId
  activeRiskPoint: RiskPoint | null
  activeRouteState: RiskState
  activeWindSpeed: number
  quality: Exclude<SandboxQuality, 'static'>
}

interface CityInstanceDefinition {
  position: WorldVectorTuple
  scale: WorldVectorTuple
  rotation?: WorldVectorTuple
  color?: THREE.Color
}

interface UrbanBuildingDefinition extends CityInstanceDefinition {
  facadeColor: THREE.Color
  windowColor: THREE.Color
}

interface CityTreeDefinition {
  position: WorldVectorTuple
  scale: number
  color: THREE.Color
}

const CITY_RIVER_WIDTH = 22
const VERTICAL_ROAD_POSITIONS = [-274, -226, -170, -112, -54, 8, 72, 138, 204, 266] as const
const HORIZONTAL_ROAD_POSITIONS = [-194, -142, -88, -30, 32, 94, 152, 202] as const
const PRIMARY_VERTICAL_ROADS = new Set([-170, 8, 204])
const PRIMARY_HORIZONTAL_ROADS = new Set([-88, 32, 152])

const FACADE_COLORS = [
  '#d9e1e0',
  '#e5e8e3',
  '#cedadb',
  '#ded5c8',
  '#cbd8da',
  '#ded8cf',
] as const

const WINDOW_COLORS = [
  '#9fd9df',
  '#b4e6df',
  '#f2ce90',
  '#8fc8d4',
] as const

const PBR_TEXTURE_ROOT = `${import.meta.env.BASE_URL}textures/pbr`

function createSeededRandom(seed: number): () => number {
  let currentSeed = seed >>> 0

  return () => {
    currentSeed = (currentSeed * 1664525 + 1013904223) >>> 0
    return currentSeed / 4294967296
  }
}

function getRiverCenterPosition(positionX: number): number {
  return 92 + Math.sin(positionX * 0.017) * 24 + Math.sin(positionX * 0.041) * 7
}

function isInsideDistrictReserve(positionX: number, positionZ: number, radius = 78): boolean {
  return CITY_DISTRICTS.some((district) => (
    Math.hypot(positionX - district.position[0], positionZ - district.position[2]) < radius
  ))
}

function isInsideRiverReserve(positionX: number, positionZ: number, margin = 12): boolean {
  return Math.abs(positionZ - getRiverCenterPosition(positionX)) < CITY_RIVER_WIDTH + margin
}

function useInstancedMeshLayout(
  meshReference: RefObject<THREE.InstancedMesh | null>,
  instanceDefinitions: readonly CityInstanceDefinition[],
): void {
  useLayoutEffect(() => {
    const instancedMesh = meshReference.current
    if (!instancedMesh) return

    const transformationObject = new THREE.Object3D()
    instanceDefinitions.forEach((instanceDefinition, instanceIndex) => {
      transformationObject.position.set(...instanceDefinition.position)
      transformationObject.rotation.set(...(instanceDefinition.rotation ?? [0, 0, 0]))
      transformationObject.scale.set(...instanceDefinition.scale)
      transformationObject.updateMatrix()
      instancedMesh.setMatrixAt(instanceIndex, transformationObject.matrix)

      if (instanceDefinition.color) {
        instancedMesh.setColorAt(instanceIndex, instanceDefinition.color)
      }
    })

    instancedMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instancedMesh.instanceMatrix.needsUpdate = true
    if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true
    instancedMesh.computeBoundingBox()
    instancedMesh.computeBoundingSphere()
  }, [instanceDefinitions, meshReference])
}

function createRiverGeometry(channelWidth: number, elevation: number): THREE.BufferGeometry {
  const riverSegmentCount = 120
  const positions: number[] = []
  const triangleIndexes: number[] = []

  for (let riverIndex = 0; riverIndex <= riverSegmentCount; riverIndex += 1) {
    const positionX = -CITY_WORLD_SIZE.width / 2
      + (riverIndex / riverSegmentCount) * CITY_WORLD_SIZE.width
    const riverCenterPositionZ = getRiverCenterPosition(positionX)
    positions.push(
      positionX,
      elevation,
      riverCenterPositionZ - channelWidth,
      positionX,
      elevation,
      riverCenterPositionZ + channelWidth,
    )

    if (riverIndex < riverSegmentCount) {
      const firstVertexIndex = riverIndex * 2
      triangleIndexes.push(
        firstVertexIndex,
        firstVertexIndex + 2,
        firstVertexIndex + 1,
        firstVertexIndex + 1,
        firstVertexIndex + 2,
        firstVertexIndex + 3,
      )
    }
  }

  const riverGeometry = new THREE.BufferGeometry()
  riverGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  riverGeometry.setIndex(triangleIndexes)
  riverGeometry.computeVertexNormals()
  riverGeometry.computeBoundingBox()
  riverGeometry.computeBoundingSphere()
  return riverGeometry
}

function createUrbanBuildingDefinitions(
  quality: Exclude<SandboxQuality, 'static'>,
): UrbanBuildingDefinition[] {
  const randomValue = createSeededRandom(926071)
  const buildingDefinitions: UrbanBuildingDefinition[] = []
  const densityScale = quality === 'high' ? 1 : quality === 'medium' ? 0.78 : 0.54

  for (let roadColumnIndex = 0; roadColumnIndex < VERTICAL_ROAD_POSITIONS.length - 1; roadColumnIndex += 1) {
    const leftRoadPosition = VERTICAL_ROAD_POSITIONS[roadColumnIndex]
    const rightRoadPosition = VERTICAL_ROAD_POSITIONS[roadColumnIndex + 1]
    if (leftRoadPosition === undefined || rightRoadPosition === undefined) continue

    for (let roadRowIndex = 0; roadRowIndex < HORIZONTAL_ROAD_POSITIONS.length - 1; roadRowIndex += 1) {
      const lowerRoadPosition = HORIZONTAL_ROAD_POSITIONS[roadRowIndex]
      const upperRoadPosition = HORIZONTAL_ROAD_POSITIONS[roadRowIndex + 1]
      if (lowerRoadPosition === undefined || upperRoadPosition === undefined) continue

      const blockCenterX = (leftRoadPosition + rightRoadPosition) / 2
      const blockCenterZ = (lowerRoadPosition + upperRoadPosition) / 2
      if (
        isInsideDistrictReserve(blockCenterX, blockCenterZ, 82)
        || isInsideRiverReserve(blockCenterX, blockCenterZ, 24)
        || randomValue() > densityScale
      ) {
        continue
      }

      const blockWidth = rightRoadPosition - leftRoadPosition - 16
      const blockDepth = upperRoadPosition - lowerRoadPosition - 16
      const distanceFromCityCore = Math.hypot(blockCenterX + 10, blockCenterZ + 38)
      const cityCoreFactor = Math.max(0, 1 - distanceFromCityCore / 265)
      const blockIsCommercial = cityCoreFactor > 0.35 && randomValue() > 0.34
      const buildingGridSize = blockIsCommercial ? 2 : randomValue() > 0.42 ? 2 : 1

      for (let buildingColumnIndex = 0; buildingColumnIndex < buildingGridSize; buildingColumnIndex += 1) {
        for (let buildingRowIndex = 0; buildingRowIndex < buildingGridSize; buildingRowIndex += 1) {
          if (buildingGridSize === 2 && randomValue() < 0.12) continue

          const parcelWidth = blockWidth / buildingGridSize
          const parcelDepth = blockDepth / buildingGridSize
          const buildingWidth = parcelWidth * (0.56 + randomValue() * 0.24)
          const buildingDepth = parcelDepth * (0.56 + randomValue() * 0.24)
          const parcelOffsetX = (buildingColumnIndex - (buildingGridSize - 1) / 2) * parcelWidth
          const parcelOffsetZ = (buildingRowIndex - (buildingGridSize - 1) / 2) * parcelDepth
          const positionX = blockCenterX + parcelOffsetX + (randomValue() - 0.5) * 2.2
          const positionZ = blockCenterZ + parcelOffsetZ + (randomValue() - 0.5) * 2.2

          if (isInsideRiverReserve(positionX, positionZ, 18)) continue

          const baseHeight = blockIsCommercial ? 18 : 8
          const heightVariation = blockIsCommercial ? 42 : 18
          const buildingHeight = baseHeight
            + heightVariation * randomValue()
            + cityCoreFactor * (blockIsCommercial ? 36 : 12)
          const facadeColor = new THREE.Color(
            FACADE_COLORS[Math.floor(randomValue() * FACADE_COLORS.length)] ?? FACADE_COLORS[0],
          )
          const windowColor = new THREE.Color(
            WINDOW_COLORS[Math.floor(randomValue() * WINDOW_COLORS.length)] ?? WINDOW_COLORS[0],
          )

          buildingDefinitions.push({
            position: [positionX, buildingHeight / 2 + 0.34, positionZ],
            scale: [buildingWidth, buildingHeight, buildingDepth],
            rotation: [0, (randomValue() - 0.5) * 0.035, 0],
            color: facadeColor,
            facadeColor,
            windowColor,
          })
        }
      }
    }
  }

  return buildingDefinitions
}

function createWindowFacadeDefinitions(
  buildingDefinitions: readonly UrbanBuildingDefinition[],
): CityInstanceDefinition[] {
  return buildingDefinitions.map((buildingDefinition) => ({
    position: [
      buildingDefinition.position[0],
      buildingDefinition.position[1],
      buildingDefinition.position[2],
    ],
    scale: [
      buildingDefinition.scale[0] + 0.18,
      Math.max(4, buildingDefinition.scale[1] - 1.2),
      buildingDefinition.scale[2] + 0.18,
    ],
    rotation: buildingDefinition.rotation,
  }))
}

function createWindowFacadeTexture(maximumAnisotropy: number): THREE.CanvasTexture {
  const textureCanvas = document.createElement('canvas')
  textureCanvas.width = 512
  textureCanvas.height = 512
  const drawingContext = textureCanvas.getContext('2d')

  if (!drawingContext) {
    throw new Error('Unable to create the cinematic facade texture.')
  }

  drawingContext.clearRect(0, 0, textureCanvas.width, textureCanvas.height)
  const windowColumns = 6
  const windowRows = 8
  const moduleWidth = textureCanvas.width / windowColumns
  const moduleHeight = textureCanvas.height / windowRows
  const randomValue = createSeededRandom(58219)

  for (let windowRow = 0; windowRow < windowRows; windowRow += 1) {
    for (let windowColumn = 0; windowColumn < windowColumns; windowColumn += 1) {
      const windowIsLit = randomValue() > 0.42
      const windowPositionX = windowColumn * moduleWidth + moduleWidth * 0.17
      const windowPositionY = windowRow * moduleHeight + moduleHeight * 0.2
      const windowWidth = moduleWidth * 0.66
      const windowHeight = moduleHeight * 0.52
      const windowGradient = drawingContext.createLinearGradient(
        windowPositionX,
        windowPositionY,
        windowPositionX,
        windowPositionY + windowHeight,
      )

      if (windowIsLit) {
        const warmWindow = randomValue() > 0.72
        windowGradient.addColorStop(0, warmWindow ? 'rgba(255, 222, 165, 0.92)' : 'rgba(170, 235, 241, 0.9)')
        windowGradient.addColorStop(1, warmWindow ? 'rgba(191, 132, 70, 0.72)' : 'rgba(52, 132, 151, 0.68)')
      } else {
        windowGradient.addColorStop(0, 'rgba(47, 82, 91, 0.28)')
        windowGradient.addColorStop(1, 'rgba(12, 32, 38, 0.2)')
      }

      drawingContext.fillStyle = windowGradient
      drawingContext.fillRect(windowPositionX, windowPositionY, windowWidth, windowHeight)
      drawingContext.strokeStyle = 'rgba(195, 230, 227, 0.16)'
      drawingContext.lineWidth = 2
      drawingContext.strokeRect(windowPositionX, windowPositionY, windowWidth, windowHeight)
    }
  }

  const facadeTexture = new THREE.CanvasTexture(textureCanvas)
  facadeTexture.colorSpace = THREE.SRGBColorSpace
  facadeTexture.wrapS = THREE.RepeatWrapping
  facadeTexture.wrapT = THREE.RepeatWrapping
  facadeTexture.repeat.set(1, 1.45)
  facadeTexture.anisotropy = maximumAnisotropy
  facadeTexture.minFilter = THREE.LinearMipmapLinearFilter
  facadeTexture.magFilter = THREE.LinearFilter
  facadeTexture.needsUpdate = true
  return facadeTexture
}

function configurePbrTexture(
  texture: THREE.Texture,
  repeatX: number,
  repeatY: number,
  maximumAnisotropy: number,
  usesSrgbColorSpace: boolean,
): void {
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  texture.anisotropy = maximumAnisotropy
  texture.colorSpace = usesSrgbColorSpace ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
}

function createRooftopDefinitions(
  buildingDefinitions: readonly UrbanBuildingDefinition[],
): CityInstanceDefinition[] {
  return buildingDefinitions
    .filter((buildingDefinition) => buildingDefinition.scale[1] > 18)
    .map((buildingDefinition, buildingIndex) => ({
      position: [
        buildingDefinition.position[0],
        buildingDefinition.scale[1] + 0.85,
        buildingDefinition.position[2],
      ],
      scale: [
        buildingDefinition.scale[0] * (buildingIndex % 3 === 0 ? 0.42 : 0.26),
        1.4 + (buildingIndex % 4) * 0.34,
        buildingDefinition.scale[2] * (buildingIndex % 3 === 0 ? 0.42 : 0.26),
      ],
      rotation: buildingDefinition.rotation,
      color: new THREE.Color(buildingIndex % 2 === 0 ? '#869297' : '#536268'),
    }))
}

function createRoadDefinitions(): {
  roadSurfaces: CityInstanceDefinition[]
  sidewalks: CityInstanceDefinition[]
  laneMarkings: CityInstanceDefinition[]
} {
  const roadSurfaces: CityInstanceDefinition[] = []
  const sidewalks: CityInstanceDefinition[] = []
  const laneMarkings: CityInstanceDefinition[] = []

  VERTICAL_ROAD_POSITIONS.forEach((positionX) => {
    const primaryRoad = PRIMARY_VERTICAL_ROADS.has(positionX)
    const roadWidth = primaryRoad ? 13 : 9
    sidewalks.push({
      position: [positionX, 0.12, 0],
      scale: [roadWidth + 4.5, 0.18, CITY_WORLD_SIZE.depth + 20],
    })
    roadSurfaces.push({
      position: [positionX, 0.24, 0],
      scale: [roadWidth, 0.16, CITY_WORLD_SIZE.depth + 18],
    })

    if (primaryRoad) {
      for (let positionZ = -208; positionZ <= 208; positionZ += 16) {
        laneMarkings.push({
          position: [positionX, 0.35, positionZ],
          scale: [0.2, 0.035, 6.2],
          color: new THREE.Color('#d8cda7'),
        })
      }
    }
  })

  HORIZONTAL_ROAD_POSITIONS.forEach((positionZ) => {
    const primaryRoad = PRIMARY_HORIZONTAL_ROADS.has(positionZ)
    const roadWidth = primaryRoad ? 13 : 9
    sidewalks.push({
      position: [0, 0.13, positionZ],
      scale: [CITY_WORLD_SIZE.width + 20, 0.18, roadWidth + 4.5],
    })
    roadSurfaces.push({
      position: [0, 0.25, positionZ],
      scale: [CITY_WORLD_SIZE.width + 18, 0.16, roadWidth],
    })

    if (primaryRoad) {
      for (let positionX = -288; positionX <= 288; positionX += 16) {
        laneMarkings.push({
          position: [positionX, 0.36, positionZ],
          scale: [6.2, 0.035, 0.2],
          color: new THREE.Color('#d8cda7'),
        })
      }
    }
  })

  return { roadSurfaces, sidewalks, laneMarkings }
}

function createBridgeDefinitions(): CityInstanceDefinition[] {
  return VERTICAL_ROAD_POSITIONS.map((positionX) => ({
    position: [positionX, 0.72, getRiverCenterPosition(positionX)],
    scale: [PRIMARY_VERTICAL_ROADS.has(positionX) ? 16 : 12, 0.75, CITY_RIVER_WIDTH * 2.35],
    color: new THREE.Color(PRIMARY_VERTICAL_ROADS.has(positionX) ? '#7d8584' : '#687272'),
  }))
}

function createTreeDefinitions(
  quality: Exclude<SandboxQuality, 'static'>,
): CityTreeDefinition[] {
  const randomValue = createSeededRandom(41087)
  const treeDefinitions: CityTreeDefinition[] = []
  const treeSpacing = quality === 'high' ? 18 : quality === 'medium' ? 26 : 36

  for (let positionX = -280; positionX <= 280; positionX += treeSpacing) {
    for (const roadPositionZ of HORIZONTAL_ROAD_POSITIONS) {
      const treePositionZ = roadPositionZ + (randomValue() > 0.5 ? 9.5 : -9.5)
      if (
        isInsideDistrictReserve(positionX, treePositionZ, 66)
        || isInsideRiverReserve(positionX, treePositionZ, 4)
        || randomValue() < 0.3
      ) {
        continue
      }

      treeDefinitions.push({
        position: [positionX + (randomValue() - 0.5) * 2, 1.9, treePositionZ],
        scale: 0.78 + randomValue() * 0.62,
        color: new THREE.Color(randomValue() > 0.5 ? '#3f6957' : '#55735d'),
      })
    }
  }

  for (let positionX = -282; positionX <= 282; positionX += treeSpacing * 1.2) {
    const riverCenterPosition = getRiverCenterPosition(positionX)
    for (const riverBankDirection of [-1, 1]) {
      treeDefinitions.push({
        position: [
          positionX + (randomValue() - 0.5) * 4,
          1.8,
          riverCenterPosition + riverBankDirection * (CITY_RIVER_WIDTH + 6),
        ],
        scale: 0.85 + randomValue() * 0.72,
        color: new THREE.Color(riverBankDirection > 0 ? '#537862' : '#456a58'),
      })
    }
  }

  return treeDefinitions
}

function UrbanFabric({ quality }: { quality: Exclude<SandboxQuality, 'static'> }) {
  const { gl } = useThree()
  const buildingMeshReference = useRef<THREE.InstancedMesh>(null)
  const windowFacadeMeshReference = useRef<THREE.InstancedMesh>(null)
  const rooftopMeshReference = useRef<THREE.InstancedMesh>(null)
  const roadSurfaceMeshReference = useRef<THREE.InstancedMesh>(null)
  const sidewalkMeshReference = useRef<THREE.InstancedMesh>(null)
  const laneMarkingMeshReference = useRef<THREE.InstancedMesh>(null)
  const bridgeMeshReference = useRef<THREE.InstancedMesh>(null)
  const treeTrunkMeshReference = useRef<THREE.InstancedMesh>(null)
  const treeCanopyMeshReference = useRef<THREE.InstancedMesh>(null)
  const asphaltTextureSet = useTexture({
    albedoMap: `${PBR_TEXTURE_ROOT}/asphalt/albedo.jpg`,
    normalMap: `${PBR_TEXTURE_ROOT}/asphalt/normal.jpg`,
    roughnessMap: `${PBR_TEXTURE_ROOT}/asphalt/roughness.jpg`,
  })
  const concreteTextureSet = useTexture({
    albedoMap: `${PBR_TEXTURE_ROOT}/concrete/albedo.jpg`,
    normalMap: `${PBR_TEXTURE_ROOT}/concrete/normal.jpg`,
    armMap: `${PBR_TEXTURE_ROOT}/concrete/arm.jpg`,
  })
  const grassTextureSet = useTexture({
    albedoMap: `${PBR_TEXTURE_ROOT}/grass/albedo.jpg`,
    normalMap: `${PBR_TEXTURE_ROOT}/grass/normal.jpg`,
    roughnessMap: `${PBR_TEXTURE_ROOT}/grass/roughness.jpg`,
  })
  const maximumSupportedAnisotropy = useMemo(() => gl.capabilities.getMaxAnisotropy(), [gl])
  const albedoAnisotropy = Math.min(quality === 'high' ? 8 : quality === 'medium' ? 4 : 2, maximumSupportedAnisotropy)
  const normalAnisotropy = Math.min(quality === 'high' ? 4 : quality === 'medium' ? 2 : 1, maximumSupportedAnisotropy)
  const scalarAnisotropy = Math.min(quality === 'high' ? 2 : 1, maximumSupportedAnisotropy)
  const windowFacadeTexture = useMemo(
    () => createWindowFacadeTexture(albedoAnisotropy),
    [albedoAnisotropy],
  )

  const buildingDefinitions = useMemo(() => createUrbanBuildingDefinitions(quality), [quality])
  const windowFacadeDefinitions = useMemo(
    () => createWindowFacadeDefinitions(buildingDefinitions),
    [buildingDefinitions],
  )
  const rooftopDefinitions = useMemo(
    () => createRooftopDefinitions(buildingDefinitions),
    [buildingDefinitions],
  )
  const roadDefinitions = useMemo(createRoadDefinitions, [])
  const bridgeDefinitions = useMemo(createBridgeDefinitions, [])
  const treeDefinitions = useMemo(() => createTreeDefinitions(quality), [quality])
  const treeTrunkDefinitions = useMemo<CityInstanceDefinition[]>(() => treeDefinitions.map(
    (treeDefinition) => ({
      position: [treeDefinition.position[0], 0.9, treeDefinition.position[2]],
      scale: [0.24 * treeDefinition.scale, 1.8 * treeDefinition.scale, 0.24 * treeDefinition.scale],
      color: new THREE.Color('#665a49'),
    }),
  ), [treeDefinitions])
  const treeCanopyDefinitions = useMemo<CityInstanceDefinition[]>(() => treeDefinitions.map(
    (treeDefinition) => ({
      position: treeDefinition.position,
      scale: [1.45 * treeDefinition.scale, 2.1 * treeDefinition.scale, 1.45 * treeDefinition.scale],
      color: treeDefinition.color,
    }),
  ), [treeDefinitions])
  const riverGeometry = useMemo(() => createRiverGeometry(CITY_RIVER_WIDTH, 0.31), [])
  const riverGlowGeometry = useMemo(() => createRiverGeometry(CITY_RIVER_WIDTH * 0.82, 0.34), [])

  useEffect(() => () => {
    riverGeometry.dispose()
    riverGlowGeometry.dispose()
    windowFacadeTexture.dispose()
  }, [riverGeometry, riverGlowGeometry, windowFacadeTexture])

  useEffect(() => {
    configurePbrTexture(asphaltTextureSet.albedoMap, 6, 22, albedoAnisotropy, true)
    configurePbrTexture(asphaltTextureSet.normalMap, 6, 22, normalAnisotropy, false)
    configurePbrTexture(asphaltTextureSet.roughnessMap, 6, 22, scalarAnisotropy, false)
    configurePbrTexture(concreteTextureSet.albedoMap, 2.5, 7, albedoAnisotropy, true)
    configurePbrTexture(concreteTextureSet.normalMap, 2.5, 7, normalAnisotropy, false)
    configurePbrTexture(concreteTextureSet.armMap, 2.5, 7, scalarAnisotropy, false)
    configurePbrTexture(grassTextureSet.albedoMap, 42, 34, albedoAnisotropy, true)
    configurePbrTexture(grassTextureSet.normalMap, 42, 34, normalAnisotropy, false)
    configurePbrTexture(grassTextureSet.roughnessMap, 42, 34, scalarAnisotropy, false)
  }, [
    asphaltTextureSet,
    concreteTextureSet,
    grassTextureSet,
    albedoAnisotropy,
    normalAnisotropy,
    scalarAnisotropy,
  ])

  useInstancedMeshLayout(buildingMeshReference, buildingDefinitions)
  useInstancedMeshLayout(windowFacadeMeshReference, windowFacadeDefinitions)
  useInstancedMeshLayout(rooftopMeshReference, rooftopDefinitions)
  useInstancedMeshLayout(roadSurfaceMeshReference, roadDefinitions.roadSurfaces)
  useInstancedMeshLayout(sidewalkMeshReference, roadDefinitions.sidewalks)
  useInstancedMeshLayout(laneMarkingMeshReference, roadDefinitions.laneMarkings)
  useInstancedMeshLayout(bridgeMeshReference, bridgeDefinitions)
  useInstancedMeshLayout(treeTrunkMeshReference, treeTrunkDefinitions)
  useInstancedMeshLayout(treeCanopyMeshReference, treeCanopyDefinitions)

  return (
    <group>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1_120, 900]} />
        <meshStandardMaterial
          color="#a0ad90"
          map={grassTextureSet.albedoMap}
          metalness={0}
          normalMap={grassTextureSet.normalMap}
          normalScale={new THREE.Vector2(0.48, 0.48)}
          roughness={0.98}
          roughnessMap={grassTextureSet.roughnessMap}
        />
      </mesh>

      <mesh position={[0, -0.2, 0]} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[370, 540, 96]} />
        <meshStandardMaterial color="#243c3c" metalness={0.01} roughness={0.98} />
      </mesh>

      <Grid
        args={[CITY_WORLD_SIZE.width + 70, CITY_WORLD_SIZE.depth + 70]}
        cellColor="#55756e"
        cellSize={10}
        cellThickness={0.3}
        fadeDistance={520}
        fadeStrength={1.4}
        infiniteGrid={false}
        position={[0, 0.05, 0]}
        sectionColor="#76958d"
        sectionSize={50}
        sectionThickness={0.55}
      />

      <mesh geometry={riverGeometry} receiveShadow>
        <meshPhysicalMaterial
          clearcoat={0.82}
          clearcoatRoughness={0.18}
          color="#276779"
          metalness={0}
          roughness={0.24}
        />
      </mesh>
      <mesh geometry={riverGlowGeometry}>
        <meshBasicMaterial
          color="#6eb4bd"
          opacity={0.08}
          toneMapped={false}
          transparent
        />
      </mesh>

      <instancedMesh
        args={[undefined, undefined, roadDefinitions.sidewalks.length]}
        count={roadDefinitions.sidewalks.length}
        receiveShadow
        ref={sidewalkMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#d8d9d2"
          map={concreteTextureSet.albedoMap}
          metalness={0}
          normalMap={concreteTextureSet.normalMap}
          normalScale={new THREE.Vector2(0.22, 0.22)}
          roughness={0.96}
          roughnessMap={concreteTextureSet.armMap}
        />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, roadDefinitions.roadSurfaces.length]}
        count={roadDefinitions.roadSurfaces.length}
        receiveShadow
        ref={roadSurfaceMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#b9bec0"
          map={asphaltTextureSet.albedoMap}
          metalness={0}
          normalMap={asphaltTextureSet.normalMap}
          normalScale={new THREE.Vector2(0.34, 0.34)}
          roughness={0.94}
          roughnessMap={asphaltTextureSet.roughnessMap}
        />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, roadDefinitions.laneMarkings.length]}
        count={roadDefinitions.laneMarkings.length}
        ref={laneMarkingMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#ffffff" opacity={0.74} toneMapped={false} transparent />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, bridgeDefinitions.length]}
        castShadow={quality === 'high'}
        count={bridgeDefinitions.length}
        receiveShadow
        ref={bridgeMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#ffffff" metalness={0.04} roughness={0.78} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, buildingDefinitions.length]}
        castShadow={quality !== 'low'}
        count={buildingDefinitions.length}
        receiveShadow={quality !== 'low'}
        ref={buildingMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshPhysicalMaterial
          clearcoat={0.04}
          clearcoatRoughness={0.8}
          color="#ffffff"
          map={concreteTextureSet.albedoMap}
          metalness={0}
          normalMap={concreteTextureSet.normalMap}
          normalScale={new THREE.Vector2(0.24, 0.24)}
          roughness={0.92}
          roughnessMap={concreteTextureSet.armMap}
        />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, windowFacadeDefinitions.length]}
        count={windowFacadeDefinitions.length}
        ref={windowFacadeMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial attach="material-0" depthWrite={false} map={windowFacadeTexture} opacity={0.72} toneMapped={false} transparent />
        <meshBasicMaterial attach="material-1" depthWrite={false} map={windowFacadeTexture} opacity={0.72} toneMapped={false} transparent />
        <meshBasicMaterial attach="material-2" visible={false} />
        <meshBasicMaterial attach="material-3" visible={false} />
        <meshBasicMaterial attach="material-4" depthWrite={false} map={windowFacadeTexture} opacity={0.72} toneMapped={false} transparent />
        <meshBasicMaterial attach="material-5" depthWrite={false} map={windowFacadeTexture} opacity={0.72} toneMapped={false} transparent />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, rooftopDefinitions.length]}
        castShadow={quality === 'high'}
        count={rooftopDefinitions.length}
        receiveShadow
        ref={rooftopMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#ffffff" metalness={0.35} roughness={0.55} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, treeTrunkDefinitions.length]}
        count={treeTrunkDefinitions.length}
        ref={treeTrunkMeshReference}
      >
        <cylinderGeometry args={[1, 1, 1, 7]} />
        <meshStandardMaterial color="#ffffff" roughness={0.95} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, treeCanopyDefinitions.length]}
        castShadow={quality === 'high'}
        count={treeCanopyDefinitions.length}
        ref={treeCanopyMeshReference}
      >
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.9} />
      </instancedMesh>

      <CivicSkyline quality={quality} />
      <RiverPromenade />
    </group>
  )
}

function CivicSkyline({ quality }: { quality: Exclude<SandboxQuality, 'static'> }) {
  const crownColor = '#b8e4df'

  return (
    <group position={[-12, 0.35, -36]}>
      <RoundedBox args={[24, 8, 20]} castShadow position={[0, 4, 0]} radius={1.8} receiveShadow smoothness={4}>
        <meshPhysicalMaterial clearcoat={0.35} color="#586d73" metalness={0.18} roughness={0.42} />
      </RoundedBox>
      <RoundedBox args={[12, 72, 12]} castShadow position={[0, 44, 0]} radius={2.4} receiveShadow smoothness={4}>
        <meshPhysicalMaterial clearcoat={0.48} color="#6f858b" metalness={0.26} roughness={0.3} />
      </RoundedBox>
      {Array.from({ length: 9 }, (_, bandIndex) => (
        <mesh key={bandIndex} position={[0, 14 + bandIndex * 7, 0]}>
          <boxGeometry args={[12.18, 0.32, 12.18]} />
          <meshBasicMaterial color={bandIndex % 3 === 0 ? '#f0c37e' : '#8bd1d7'} opacity={0.7} toneMapped={false} transparent />
        </mesh>
      ))}
      <mesh position={[0, 83, 0]}>
        <cylinderGeometry args={[0.3, 0.55, 14, 8]} />
        <meshBasicMaterial color={crownColor} toneMapped={false} />
      </mesh>
      <mesh position={[0, 90.5, 0]}>
        <sphereGeometry args={[1.05, 12, 8]} />
        <meshBasicMaterial color="#d5fff5" toneMapped={false} />
      </mesh>

      <TerracedTower position={[-31, 0, 12]} rotationY={0.08} scale={quality === 'low' ? 0.82 : 1} />
      <TerracedTower position={[31, 0, -8]} rotationY={-0.12} scale={quality === 'low' ? 0.78 : 0.94} />
      <CulturalCommandCenter />
    </group>
  )
}

function TerracedTower({
  position,
  rotationY,
  scale,
}: {
  position: WorldVectorTuple
  rotationY: number
  scale: number
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={scale}>
      <RoundedBox args={[18, 11, 16]} castShadow position={[0, 5.5, 0]} radius={1.4} receiveShadow smoothness={4}>
        <meshStandardMaterial color="#6b7475" metalness={0.15} roughness={0.48} />
      </RoundedBox>
      <RoundedBox args={[14, 19, 13]} castShadow position={[0, 20.5, 0]} radius={1.2} receiveShadow smoothness={4}>
        <meshPhysicalMaterial clearcoat={0.32} color="#72858a" metalness={0.2} roughness={0.38} />
      </RoundedBox>
      <RoundedBox args={[10, 23, 10]} castShadow position={[0, 41.5, 0]} radius={1} receiveShadow smoothness={4}>
        <meshPhysicalMaterial clearcoat={0.42} color="#667e86" metalness={0.25} roughness={0.32} />
      </RoundedBox>
      {[12, 20, 29, 38, 47].map((windowBandHeight, windowBandIndex) => (
        <mesh key={windowBandHeight} position={[0, windowBandHeight, 0]}>
          <boxGeometry args={[
            windowBandIndex < 2 ? 14.15 : 10.15,
            0.28,
            windowBandIndex < 2 ? 13.15 : 10.15,
          ]} />
          <meshBasicMaterial color="#9edce0" opacity={0.58} toneMapped={false} transparent />
        </mesh>
      ))}
    </group>
  )
}

function CulturalCommandCenter() {
  return (
    <group position={[0, 0, 34]}>
      <mesh castShadow position={[0, 4.2, 0]} receiveShadow>
        <cylinderGeometry args={[17, 20, 8.4, 48]} />
        <meshPhysicalMaterial clearcoat={0.26} color="#657477" metalness={0.2} roughness={0.4} />
      </mesh>
      <mesh position={[0, 8.8, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[8, 17.3, 48]} />
        <meshBasicMaterial color="#83d1cb" opacity={0.28} side={THREE.DoubleSide} toneMapped={false} transparent />
      </mesh>
      <mesh position={[0, 12.2, 0]}>
        <sphereGeometry args={[8.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial
          clearcoat={0.8}
          color="#5a8892"
          metalness={0.24}
          opacity={0.78}
          roughness={0.18}
          transparent
        />
      </mesh>
    </group>
  )
}

function RiverPromenade() {
  const northBankPoints = useMemo<WorldVectorTuple[]>(() => Array.from({ length: 97 }, (_, pointIndex) => {
    const positionX = -300 + (pointIndex / 96) * 600
    return [positionX, 0.48, getRiverCenterPosition(positionX) - CITY_RIVER_WIDTH - 2.2]
  }), [])
  const southBankPoints = useMemo<WorldVectorTuple[]>(() => Array.from({ length: 97 }, (_, pointIndex) => {
    const positionX = -300 + (pointIndex / 96) * 600
    return [positionX, 0.48, getRiverCenterPosition(positionX) + CITY_RIVER_WIDTH + 2.2]
  }), [])

  return (
    <group>
      <Line color="#b7e5dc" lineWidth={1.15} opacity={0.48} points={northBankPoints} transparent />
      <Line color="#b7e5dc" lineWidth={1.15} opacity={0.48} points={southBankPoints} transparent />
    </group>
  )
}

function DistrictFocusPlatform({
  scenarioId,
  isActive,
}: {
  scenarioId: DemoScenarioId
  isActive: boolean
}) {
  const district = getCityDistrict(scenarioId)
  const districtColor = scenarioId === 'recommended'
    ? '#6fd6b7'
    : scenarioId === 'reschedule'
      ? '#e0b36e'
      : '#69c5ce'
  const markerPositions: readonly WorldVectorTuple[] = [
    [-47, 0.3, -47],
    [47, 0.3, -47],
    [47, 0.3, 47],
    [-47, 0.3, 47],
  ]

  return (
    <group position={district.position}>
      <mesh position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[54, 56, 64]} />
        <meshBasicMaterial color={districtColor} opacity={isActive ? 0.72 : 0.2} toneMapped={false} transparent />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[56, 64]} />
        <meshBasicMaterial color={districtColor} opacity={isActive ? 0.075 : 0.018} transparent />
      </mesh>
      {markerPositions.map((markerPosition, markerIndex) => (
        <group key={markerIndex} position={markerPosition}>
          <mesh position={[0, isActive ? 3.2 : 1.2, 0]}>
            <cylinderGeometry args={[0.08, 0.08, isActive ? 6.4 : 2.4, 6]} />
            <meshBasicMaterial color={districtColor} opacity={isActive ? 0.82 : 0.3} toneMapped={false} transparent />
          </mesh>
          <mesh position={[0, isActive ? 6.6 : 2.6, 0]}>
            <octahedronGeometry args={[isActive ? 0.55 : 0.32, 0]} />
            <meshBasicMaterial color={districtColor} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function createAirNetworkCurve(districtPosition: WorldVectorTuple): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(-12, 36, -36),
    new THREE.Vector3(districtPosition[0] * 0.38, 42, districtPosition[2] * 0.28),
    new THREE.Vector3(districtPosition[0] * 0.72, 31, districtPosition[2] * 0.72),
    new THREE.Vector3(districtPosition[0], 17, districtPosition[2]),
  ])
}

function AirNetworkPulse({
  curve,
  color,
  phaseOffset,
}: {
  curve: THREE.CatmullRomCurve3
  color: string
  phaseOffset: number
}) {
  const pulseReference = useRef<THREE.Mesh>(null)

  useFrame(({ clock }) => {
    const pulseMesh = pulseReference.current
    if (!pulseMesh) return
    const routeProgress = (clock.elapsedTime * 0.065 + phaseOffset) % 1
    pulseMesh.position.copy(curve.getPointAt(routeProgress))
  })

  return (
    <mesh ref={pulseReference}>
      <sphereGeometry args={[1.05, 12, 8]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  )
}

function CityAirNetwork({ activeScenarioId }: { activeScenarioId: DemoScenarioId }) {
  const networkDefinitions = useMemo(() => CITY_DISTRICTS.map((district) => {
    const curve = createAirNetworkCurve(district.position)
    return {
      district,
      curve,
      points: curve.getPoints(72).map((point) => point.toArray() as [number, number, number]),
    }
  }), [])

  return (
    <group>
      {networkDefinitions.map((networkDefinition) => {
        const networkIsActive = networkDefinition.district.scenarioId === activeScenarioId
        const networkColor = networkDefinition.district.scenarioId === 'recommended'
          ? '#68d9b4'
          : networkDefinition.district.scenarioId === 'reschedule'
            ? '#e0ad63'
            : '#64cbd3'

        return (
          <group key={networkDefinition.district.scenarioId}>
            <Line
              color={networkColor}
              lineWidth={networkIsActive ? 7 : 3}
              opacity={networkIsActive ? 0.1 : 0.035}
              points={networkDefinition.points}
              transparent
            />
            <Line
              color={networkColor}
              dashed={!networkIsActive}
              dashSize={5}
              gapSize={4}
              lineWidth={networkIsActive ? 1.8 : 0.8}
              opacity={networkIsActive ? 0.84 : 0.24}
              points={networkDefinition.points}
              transparent
            />
            {networkIsActive ? (
              <>
                <AirNetworkPulse curve={networkDefinition.curve} color={networkColor} phaseOffset={0} />
                <AirNetworkPulse curve={networkDefinition.curve} color={networkColor} phaseOffset={0.5} />
              </>
            ) : null}
          </group>
        )
      })}
      <mesh position={[-12, 36, -36]}>
        <sphereGeometry args={[2.4, 16, 10]} />
        <meshBasicMaterial color="#b5f5e7" toneMapped={false} />
      </mesh>
    </group>
  )
}

export function CinematicCityWorld({
  activeScenarioId,
  activeRiskPoint,
  activeRouteState,
  activeWindSpeed,
  quality,
}: CinematicCityWorldProps) {
  return (
    <group>
      <UrbanFabric quality={quality} />
      <CityAirNetwork activeScenarioId={activeScenarioId} />

      {CITY_DISTRICTS.map((district) => {
        const districtIsActive = district.scenarioId === activeScenarioId

        return (
          <group key={district.scenarioId}>
            <DistrictFocusPlatform isActive={districtIsActive} scenarioId={district.scenarioId} />
            <group position={district.position}>
              <IndustrySceneAssets
                isActive={districtIsActive}
                riskPoint={districtIsActive ? activeRiskPoint : null}
                routeState={districtIsActive ? activeRouteState : 'unknown'}
                scenarioId={district.scenarioId}
                showRoute={districtIsActive}
                windSpeed={district.scenarioId === 'reschedule' ? activeWindSpeed : 3.2}
              />
            </group>
          </group>
        )
      })}
    </group>
  )
}
