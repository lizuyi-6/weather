import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import * as THREE from 'three'
import type { DemoScenarioId } from '../adapters/demoWeather'
import type { RiskPoint, RiskState } from '../domain/model'

type VectorTuple = readonly [number, number, number]

interface InstanceDefinition {
  position: VectorTuple
  rotation?: VectorTuple
  scale?: VectorTuple
  color?: THREE.Color
}

interface IndustrySceneAssetsProps {
  isActive?: boolean
  scenarioId: DemoScenarioId
  riskPoint: RiskPoint | null
  routeState: RiskState
  showRoute?: boolean
  windSpeed: number
}

interface WindTurbineDefinition {
  positionX: number
  positionZ: number
  groundHeight: number
  phaseOffset: number
}

interface WetlandIslandDefinition {
  position: VectorTuple
  scale: VectorTuple
}

const ROUTE_COLORS: Record<RiskState, string> = {
  safe: '#78a896',
  caution: '#c49a5a',
  blocked: '#c85f57',
  unknown: '#7d898c',
}

const SCENARIO_EVIDENCE_LOCATIONS: Record<DemoScenarioId, readonly VectorTuple[]> = {
  recommended: [
    [-20, 0.2, -12],
    [2, 0.2, 5],
    [24, 0.2, -16],
  ],
  reschedule: [
    [-22, 4.8, -12],
    [3, 4.5, -8],
    [23, 3.8, 10],
  ],
  'no-window': [
    [-20, 0.35, -7],
    [2, 0.35, 3],
    [23, 0.35, 13],
  ],
}

const WETLAND_ISLANDS: readonly WetlandIslandDefinition[] = [
  { position: [-24, 0.12, -18], scale: [7.5, 0.45, 5.2] },
  { position: [-10, 0.1, 13], scale: [8.8, 0.42, 5.7] },
  { position: [7, 0.11, -15], scale: [7.2, 0.4, 5] },
  { position: [22, 0.1, 14], scale: [8.5, 0.5, 5.8] },
  { position: [29, 0.1, -18], scale: [5.8, 0.38, 4.4] },
]

function createSeededRandom(seed: number): () => number {
  let currentSeed = seed >>> 0

  return () => {
    currentSeed = (currentSeed * 1664525 + 1013904223) >>> 0
    return currentSeed / 4294967296
  }
}

function createSolarCellTexture(): THREE.CanvasTexture {
  const textureCanvas = document.createElement('canvas')
  textureCanvas.width = 512
  textureCanvas.height = 256
  const drawingContext = textureCanvas.getContext('2d')

  if (!drawingContext) {
    throw new Error('Unable to create the solar cell texture.')
  }

  const backgroundGradient = drawingContext.createLinearGradient(0, 0, 512, 256)
  backgroundGradient.addColorStop(0, '#123b52')
  backgroundGradient.addColorStop(0.52, '#286f8d')
  backgroundGradient.addColorStop(1, '#17495f')
  drawingContext.fillStyle = backgroundGradient
  drawingContext.fillRect(0, 0, 512, 256)

  const cellColumns = 8
  const cellRows = 4
  const cellWidth = textureCanvas.width / cellColumns
  const cellHeight = textureCanvas.height / cellRows
  const randomValue = createSeededRandom(76329)

  for (let cellRow = 0; cellRow < cellRows; cellRow += 1) {
    for (let cellColumn = 0; cellColumn < cellColumns; cellColumn += 1) {
      const cellPositionX = cellColumn * cellWidth
      const cellPositionY = cellRow * cellHeight
      const cellLightness = 54 + Math.round(randomValue() * 14)
      const cellGradient = drawingContext.createLinearGradient(
        cellPositionX,
        cellPositionY,
        cellPositionX + cellWidth,
        cellPositionY + cellHeight,
      )

      cellGradient.addColorStop(0, `hsl(196 55% ${cellLightness - 16}%)`)
      cellGradient.addColorStop(0.52, `hsl(190 58% ${cellLightness}%)`)
      cellGradient.addColorStop(1, `hsl(202 60% ${cellLightness - 20}%)`)
      drawingContext.fillStyle = cellGradient
      drawingContext.fillRect(
        cellPositionX + 3,
        cellPositionY + 3,
        cellWidth - 6,
        cellHeight - 6,
      )

      drawingContext.strokeStyle = 'rgba(211, 239, 243, 0.32)'
      drawingContext.lineWidth = 1.4
      drawingContext.beginPath()
      drawingContext.moveTo(cellPositionX + cellWidth * 0.34, cellPositionY + 7)
      drawingContext.lineTo(cellPositionX + cellWidth * 0.34, cellPositionY + cellHeight - 7)
      drawingContext.moveTo(cellPositionX + cellWidth * 0.66, cellPositionY + 7)
      drawingContext.lineTo(cellPositionX + cellWidth * 0.66, cellPositionY + cellHeight - 7)
      drawingContext.stroke()
    }
  }

  drawingContext.strokeStyle = 'rgba(218, 239, 240, 0.68)'
  drawingContext.lineWidth = 4
  drawingContext.strokeRect(2, 2, textureCanvas.width - 4, textureCanvas.height - 4)

  const solarCellTexture = new THREE.CanvasTexture(textureCanvas)
  solarCellTexture.colorSpace = THREE.SRGBColorSpace
  solarCellTexture.minFilter = THREE.LinearMipmapLinearFilter
  solarCellTexture.magFilter = THREE.LinearFilter
  solarCellTexture.needsUpdate = true
  return solarCellTexture
}

function useInstancedMeshLayout(
  meshReference: RefObject<THREE.InstancedMesh | null>,
  instanceDefinitions: readonly InstanceDefinition[],
): void {
  useLayoutEffect(() => {
    const instancedMesh = meshReference.current
    if (!instancedMesh) return

    const transformationObject = new THREE.Object3D()
    instanceDefinitions.forEach((instanceDefinition, instanceIndex) => {
      transformationObject.position.set(...instanceDefinition.position)
      transformationObject.rotation.set(...(instanceDefinition.rotation ?? [0, 0, 0]))
      transformationObject.scale.set(...(instanceDefinition.scale ?? [1, 1, 1]))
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

function SolarPanelField() {
  const panelMeshReference = useRef<THREE.InstancedMesh>(null)
  const supportMeshReference = useRef<THREE.InstancedMesh>(null)
  const corridorMeshReference = useRef<THREE.InstancedMesh>(null)
  const inverterMeshReference = useRef<THREE.InstancedMesh>(null)
  const transformerMeshReference = useRef<THREE.InstancedMesh>(null)
  const solarCellTexture = useMemo(() => createSolarCellTexture(), [])

  useEffect(() => () => solarCellTexture.dispose(), [solarCellTexture])

  const panelDefinitions = useMemo<InstanceDefinition[]>(() => {
    const definitions: InstanceDefinition[] = []
    const randomValue = createSeededRandom(49281)

    for (let panelRow = 0; panelRow < 8; panelRow += 1) {
      for (let panelColumn = 0; panelColumn < 14; panelColumn += 1) {
        const inspectionAisleOffset = panelColumn >= 7 ? 2.7 : 0
        const serviceRoadOffset = panelRow >= 4 ? 3.6 : 0
        definitions.push({
          position: [
            -29 + panelColumn * 4.25 + inspectionAisleOffset,
            1.42 + randomValue() * 0.03,
            -24 + panelRow * 5.25 + serviceRoadOffset,
          ],
          rotation: [-0.24, 0.06, 0],
          color: new THREE.Color(panelRow % 2 === 0 ? '#d9f2f4' : '#cfe9ef'),
        })
      }
    }

    return definitions
  }, [])

  const supportDefinitions = useMemo<InstanceDefinition[]>(() => panelDefinitions.map(
    (panelDefinition) => ({
      position: [panelDefinition.position[0], 0.78, panelDefinition.position[2]],
      rotation: [0, 0.06, 0],
    }),
  ), [panelDefinitions])

  const corridorDefinitions = useMemo<InstanceDefinition[]>(() => [
    { position: [1.3, 0.08, -1.2], scale: [3.1, 0.12, 58] },
    { position: [0, 0.075, 0.8], scale: [67, 0.12, 3.2] },
    { position: [-34, 0.075, 0], scale: [2.2, 0.12, 62] },
    { position: [34, 0.075, 0], scale: [2.2, 0.12, 62] },
  ], [])

  const inverterDefinitions = useMemo<InstanceDefinition[]>(() => [
    { position: [-22, 1.05, 0.6], scale: [4.2, 2.1, 2.2] },
    { position: [-7, 1.05, 0.6], scale: [4.2, 2.1, 2.2] },
    { position: [10, 1.05, 0.6], scale: [4.2, 2.1, 2.2] },
    { position: [25, 1.05, 0.6], scale: [4.2, 2.1, 2.2] },
  ], [])

  const transformerDefinitions = useMemo<InstanceDefinition[]>(() => [
    { position: [25, 1.25, 24], scale: [2.8, 2.5, 2.1] },
    { position: [29, 1.25, 24], scale: [2.8, 2.5, 2.1] },
    { position: [33, 1.25, 24], scale: [2.8, 2.5, 2.1] },
  ], [])

  useInstancedMeshLayout(panelMeshReference, panelDefinitions)
  useInstancedMeshLayout(supportMeshReference, supportDefinitions)
  useInstancedMeshLayout(corridorMeshReference, corridorDefinitions)
  useInstancedMeshLayout(inverterMeshReference, inverterDefinitions)
  useInstancedMeshLayout(transformerMeshReference, transformerDefinitions)

  return (
    <group>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[82, 70]} />
        <meshStandardMaterial color="#526158" metalness={0} roughness={0.96} />
      </mesh>

      <instancedMesh
        args={[undefined, undefined, panelDefinitions.length]}
        castShadow
        count={panelDefinitions.length}
        receiveShadow
        ref={panelMeshReference}
      >
        <boxGeometry args={[3.55, 0.11, 2.25]} />
        <meshPhysicalMaterial
          clearcoat={0.86}
          clearcoatRoughness={0.18}
          color="#ffffff"
          map={solarCellTexture}
          metalness={0}
          roughness={0.24}
        />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, supportDefinitions.length]}
        count={supportDefinitions.length}
        ref={supportMeshReference}
      >
        <boxGeometry args={[0.12, 1.42, 0.12]} />
        <meshStandardMaterial color="#596361" metalness={0.48} roughness={0.58} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, corridorDefinitions.length]}
        count={corridorDefinitions.length}
        receiveShadow
        ref={corridorMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#4a504b" metalness={0.04} roughness={0.94} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, inverterDefinitions.length]}
        castShadow
        count={inverterDefinitions.length}
        receiveShadow
        ref={inverterMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#68706b" metalness={0.32} roughness={0.62} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, transformerDefinitions.length]}
        castShadow
        count={transformerDefinitions.length}
        receiveShadow
        ref={transformerMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#59625e" metalness={0.42} roughness={0.56} />
      </instancedMesh>

      <SubstationGantries />
      <InspectionLandingPad />
    </group>
  )
}

function SubstationGantries() {
  const gantryPostReference = useRef<THREE.InstancedMesh>(null)
  const crossbarReference = useRef<THREE.InstancedMesh>(null)
  const gantryPostDefinitions = useMemo<InstanceDefinition[]>(() => {
    const definitions: InstanceDefinition[] = []
    for (const positionX of [23, 28, 33, 38]) {
      definitions.push(
        { position: [positionX, 2.6, 18] },
        { position: [positionX, 2.6, 30] },
      )
    }
    return definitions
  }, [])
  const crossbarDefinitions = useMemo<InstanceDefinition[]>(() => [
    { position: [23, 5, 24], scale: [0.16, 0.16, 12] },
    { position: [28, 5, 24], scale: [0.16, 0.16, 12] },
    { position: [33, 5, 24], scale: [0.16, 0.16, 12] },
    { position: [38, 5, 24], scale: [0.16, 0.16, 12] },
  ], [])

  useInstancedMeshLayout(gantryPostReference, gantryPostDefinitions)
  useInstancedMeshLayout(crossbarReference, crossbarDefinitions)

  return (
    <group>
      <instancedMesh
        args={[undefined, undefined, gantryPostDefinitions.length]}
        count={gantryPostDefinitions.length}
        ref={gantryPostReference}
      >
        <cylinderGeometry args={[0.09, 0.13, 5.2, 7]} />
        <meshStandardMaterial color="#76807b" metalness={0.58} roughness={0.5} />
      </instancedMesh>
      <instancedMesh
        args={[undefined, undefined, crossbarDefinitions.length]}
        count={crossbarDefinitions.length}
        ref={crossbarReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#76807b" metalness={0.58} roughness={0.5} />
      </instancedMesh>
    </group>
  )
}

function InspectionLandingPad() {
  return (
    <group position={[-29, 0.12, 26]}>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[4.2, 32]} />
        <meshStandardMaterial color="#3e4744" metalness={0.08} roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.35, 3.58, 32]} />
        <meshBasicMaterial color="#81958c" transparent opacity={0.78} />
      </mesh>
      <mesh position={[-0.85, 0.07, 0]}>
        <boxGeometry args={[0.28, 0.08, 3.3]} />
        <meshBasicMaterial color="#81958c" />
      </mesh>
      <mesh position={[0.85, 0.07, 0]}>
        <boxGeometry args={[0.28, 0.08, 3.3]} />
        <meshBasicMaterial color="#81958c" />
      </mesh>
      <mesh position={[0, 0.07, 0]}>
        <boxGeometry args={[1.7, 0.08, 0.28]} />
        <meshBasicMaterial color="#81958c" />
      </mesh>
    </group>
  )
}

function getRidgeHeight(positionX: number, positionZ: number): number {
  const primaryRidgeCenter = -9 + Math.sin(positionX * 0.09) * 4
  const secondaryRidgeCenter = 14 - Math.cos(positionX * 0.08) * 5
  const primaryRidge = 4.6 * Math.exp(-((positionZ - primaryRidgeCenter) ** 2) / 72)
  const secondaryRidge = 3.5 * Math.exp(-((positionZ - secondaryRidgeCenter) ** 2) / 58)
  const surfaceVariation = Math.sin(positionX * 0.13) * 0.55 + Math.cos(positionZ * 0.2) * 0.28
  return primaryRidge + secondaryRidge + surfaceVariation - 1.6
}

function createRidgeGeometry(): THREE.BufferGeometry {
  const horizontalSegments = 44
  const depthSegments = 36
  const positions: number[] = []
  const triangleIndexes: number[] = []

  for (let depthIndex = 0; depthIndex <= depthSegments; depthIndex += 1) {
    const positionZ = -35 + (depthIndex / depthSegments) * 70
    for (let horizontalIndex = 0; horizontalIndex <= horizontalSegments; horizontalIndex += 1) {
      const positionX = -41 + (horizontalIndex / horizontalSegments) * 82
      positions.push(positionX, getRidgeHeight(positionX, positionZ), positionZ)
    }
  }

  const rowVertexCount = horizontalSegments + 1
  for (let depthIndex = 0; depthIndex < depthSegments; depthIndex += 1) {
    for (let horizontalIndex = 0; horizontalIndex < horizontalSegments; horizontalIndex += 1) {
      const upperLeftIndex = depthIndex * rowVertexCount + horizontalIndex
      const lowerLeftIndex = upperLeftIndex + rowVertexCount
      triangleIndexes.push(
        upperLeftIndex,
        lowerLeftIndex,
        upperLeftIndex + 1,
        upperLeftIndex + 1,
        lowerLeftIndex,
        lowerLeftIndex + 1,
      )
    }
  }

  const ridgeGeometry = new THREE.BufferGeometry()
  ridgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  ridgeGeometry.setIndex(triangleIndexes)
  ridgeGeometry.computeVertexNormals()
  ridgeGeometry.computeBoundingBox()
  ridgeGeometry.computeBoundingSphere()
  return ridgeGeometry
}

function createWindTurbineDefinitions(): WindTurbineDefinition[] {
  const randomValue = createSeededRandom(73117)
  const primaryRidgePositions = [-33, -24, -15, -6, 3, 12, 21, 30].map((positionX) => ({
    positionX,
    positionZ: -9 + Math.sin(positionX * 0.09) * 4,
  }))
  const secondaryRidgePositions = [-29, -19, -9, 1, 11, 21, 31].map((positionX) => ({
    positionX,
    positionZ: 14 - Math.cos(positionX * 0.08) * 5,
  }))

  return [...primaryRidgePositions, ...secondaryRidgePositions].map((position) => ({
    ...position,
    groundHeight: getRidgeHeight(position.positionX, position.positionZ),
    phaseOffset: randomValue() * Math.PI * 2,
  }))
}

function WindFarm({ isActive, windSpeed }: { isActive: boolean; windSpeed: number }) {
  const ridgeGeometry = useMemo(createRidgeGeometry, [])
  const turbineDefinitions = useMemo(createWindTurbineDefinitions, [])
  const towerMeshReference = useRef<THREE.InstancedMesh>(null)
  const nacelleMeshReference = useRef<THREE.InstancedMesh>(null)
  const hubMeshReference = useRef<THREE.InstancedMesh>(null)
  const platformMeshReference = useRef<THREE.InstancedMesh>(null)

  useEffect(() => () => ridgeGeometry.dispose(), [ridgeGeometry])

  const towerDefinitions = useMemo<InstanceDefinition[]>(() => turbineDefinitions.map(
    (turbineDefinition) => ({
      position: [
        turbineDefinition.positionX,
        turbineDefinition.groundHeight + 7.1,
        turbineDefinition.positionZ,
      ],
    }),
  ), [turbineDefinitions])

  const nacelleDefinitions = useMemo<InstanceDefinition[]>(() => turbineDefinitions.map(
    (turbineDefinition) => ({
      position: [
        turbineDefinition.positionX,
        turbineDefinition.groundHeight + 14.3,
        turbineDefinition.positionZ + 0.14,
      ],
    }),
  ), [turbineDefinitions])

  const hubDefinitions = useMemo<InstanceDefinition[]>(() => turbineDefinitions.map(
    (turbineDefinition) => ({
      position: [
        turbineDefinition.positionX,
        turbineDefinition.groundHeight + 14.3,
        turbineDefinition.positionZ + 0.92,
      ],
    }),
  ), [turbineDefinitions])

  const platformDefinitions = useMemo<InstanceDefinition[]>(() => [1, 5, 9, 12].map((turbineIndex) => {
    const turbineDefinition = turbineDefinitions[turbineIndex]
    if (!turbineDefinition) throw new Error('Wind turbine platform index is out of range.')
    return {
      position: [
        turbineDefinition.positionX,
        turbineDefinition.groundHeight + 0.12,
        turbineDefinition.positionZ,
      ],
      scale: [1.8, 0.18, 1.8],
    }
  }), [turbineDefinitions])

  useInstancedMeshLayout(towerMeshReference, towerDefinitions)
  useInstancedMeshLayout(nacelleMeshReference, nacelleDefinitions)
  useInstancedMeshLayout(hubMeshReference, hubDefinitions)
  useInstancedMeshLayout(platformMeshReference, platformDefinitions)

  const primaryRidgeAccessPath = useMemo(() => Array.from({ length: 64 }, (_, pointIndex) => {
    const positionX = -36 + (pointIndex / 63) * 72
    const positionZ = -9 + Math.sin(positionX * 0.09) * 4
    return [positionX, getRidgeHeight(positionX, positionZ) + 0.14, positionZ] as VectorTuple
  }), [])

  const secondaryRidgeAccessPath = useMemo(() => Array.from({ length: 64 }, (_, pointIndex) => {
    const positionX = -34 + (pointIndex / 63) * 68
    const positionZ = 14 - Math.cos(positionX * 0.08) * 5
    return [positionX, getRidgeHeight(positionX, positionZ) + 0.14, positionZ] as VectorTuple
  }), [])

  return (
    <group>
      <mesh geometry={ridgeGeometry} receiveShadow>
        <meshStandardMaterial color="#3b4943" metalness={0.02} roughness={0.98} />
      </mesh>
      <Line color="#626d65" lineWidth={2.4} points={primaryRidgeAccessPath} transparent opacity={0.72} />
      <Line color="#626d65" lineWidth={2.4} points={secondaryRidgeAccessPath} transparent opacity={0.72} />

      <instancedMesh
        args={[undefined, undefined, towerDefinitions.length]}
        castShadow
        count={towerDefinitions.length}
        receiveShadow
        ref={towerMeshReference}
      >
        <cylinderGeometry args={[0.34, 0.76, 14.2, 12]} />
        <meshStandardMaterial color="#abb3ae" metalness={0.28} roughness={0.63} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, nacelleDefinitions.length]}
        castShadow
        count={nacelleDefinitions.length}
        ref={nacelleMeshReference}
      >
        <boxGeometry args={[1.9, 0.82, 1.18]} />
        <meshStandardMaterial color="#aeb6b1" metalness={0.25} roughness={0.6} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, hubDefinitions.length]}
        count={hubDefinitions.length}
        ref={hubMeshReference}
      >
        <sphereGeometry args={[0.56, 12, 10]} />
        <meshStandardMaterial color="#c1c8c4" metalness={0.22} roughness={0.58} />
      </instancedMesh>

      <AnimatedWindTurbineBlades
        animationIsActive={isActive}
        turbineDefinitions={turbineDefinitions}
        windSpeed={windSpeed}
      />

      <instancedMesh
        args={[undefined, undefined, platformDefinitions.length]}
        count={platformDefinitions.length}
        receiveShadow
        ref={platformMeshReference}
      >
        <cylinderGeometry args={[1, 1, 1, 20]} />
        <meshStandardMaterial color="#555e58" metalness={0.16} roughness={0.82} />
      </instancedMesh>
    </group>
  )
}

function AnimatedWindTurbineBlades({
  animationIsActive,
  turbineDefinitions,
  windSpeed,
}: {
  animationIsActive: boolean
  turbineDefinitions: readonly WindTurbineDefinition[]
  windSpeed: number
}) {
  const bladeMeshReference = useRef<THREE.InstancedMesh>(null)
  const staticBladeLayoutIsCurrent = useRef(false)
  const bladeMatrices = useMemo(() => ({
    hubTranslation: new THREE.Matrix4(),
    bladeRotation: new THREE.Matrix4(),
    bladeOffset: new THREE.Matrix4().makeTranslation(0, 3.25, 0),
    bladeTransformation: new THREE.Matrix4(),
  }), [])

  useLayoutEffect(() => {
    bladeMeshReference.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }, [])

  useEffect(() => {
    staticBladeLayoutIsCurrent.current = false
  }, [animationIsActive])

  useFrame(({ clock }) => {
    const bladeMesh = bladeMeshReference.current
    if (!bladeMesh) return
    if (!animationIsActive && staticBladeLayoutIsCurrent.current) return

    const restrainedAngularVelocity = animationIsActive
      ? Math.min(0.72, 0.12 + Math.max(0, windSpeed) * 0.055)
      : 0
    let bladeInstanceIndex = 0

    turbineDefinitions.forEach((turbineDefinition) => {
      bladeMatrices.hubTranslation.makeTranslation(
        turbineDefinition.positionX,
        turbineDefinition.groundHeight + 14.3,
        turbineDefinition.positionZ + 0.98,
      )

      for (let bladeIndex = 0; bladeIndex < 3; bladeIndex += 1) {
        const bladeAngle = clock.elapsedTime * restrainedAngularVelocity
          + turbineDefinition.phaseOffset
          + bladeIndex * ((Math.PI * 2) / 3)
        bladeMatrices.bladeRotation.makeRotationZ(bladeAngle)
        bladeMatrices.bladeTransformation
          .copy(bladeMatrices.hubTranslation)
          .multiply(bladeMatrices.bladeRotation)
          .multiply(bladeMatrices.bladeOffset)
        bladeMesh.setMatrixAt(bladeInstanceIndex, bladeMatrices.bladeTransformation)
        bladeInstanceIndex += 1
      }
    })

    bladeMesh.instanceMatrix.needsUpdate = true
    staticBladeLayoutIsCurrent.current = !animationIsActive
  })

  return (
    <instancedMesh
      args={[undefined, undefined, turbineDefinitions.length * 3]}
      count={turbineDefinitions.length * 3}
      frustumCulled={false}
      ref={bladeMeshReference}
    >
      <boxGeometry args={[0.34, 6.4, 0.18]} />
      <meshStandardMaterial color="#c5ccc8" metalness={0.14} roughness={0.68} />
    </instancedMesh>
  )
}

function createChannelRibbon(
  controlPoints: readonly VectorTuple[],
  channelWidth: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(controlPoints.map((point) => new THREE.Vector3(...point)))
  const sampledPoints = curve.getPoints(72)
  const positions: number[] = []
  const triangleIndexes: number[] = []

  sampledPoints.forEach((sampledPoint, pointIndex) => {
    const curveProgress = pointIndex / (sampledPoints.length - 1)
    const tangent = curve.getTangentAt(curveProgress)
    const horizontalNormal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize()
    const leftEdge = sampledPoint.clone().addScaledVector(horizontalNormal, channelWidth / 2)
    const rightEdge = sampledPoint.clone().addScaledVector(horizontalNormal, -channelWidth / 2)
    positions.push(leftEdge.x, leftEdge.y, leftEdge.z, rightEdge.x, rightEdge.y, rightEdge.z)

    if (pointIndex < sampledPoints.length - 1) {
      const leftIndex = pointIndex * 2
      triangleIndexes.push(
        leftIndex,
        leftIndex + 2,
        leftIndex + 1,
        leftIndex + 1,
        leftIndex + 2,
        leftIndex + 3,
      )
    }
  })

  const channelGeometry = new THREE.BufferGeometry()
  channelGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  channelGeometry.setIndex(triangleIndexes)
  channelGeometry.computeVertexNormals()
  channelGeometry.computeBoundingBox()
  channelGeometry.computeBoundingSphere()
  return channelGeometry
}

function WetlandPatrolArea() {
  const islandMeshReference = useRef<THREE.InstancedMesh>(null)
  const reedStemReference = useRef<THREE.InstancedMesh>(null)
  const reedHeadReference = useRef<THREE.InstancedMesh>(null)
  const embankmentReference = useRef<THREE.InstancedMesh>(null)
  const patrolNodeReference = useRef<THREE.InstancedMesh>(null)

  const islandDefinitions = useMemo<InstanceDefinition[]>(() => WETLAND_ISLANDS.map((island) => ({
    position: island.position,
    scale: island.scale,
    color: new THREE.Color('#4b5947'),
  })), [])

  const reedDefinitions = useMemo<InstanceDefinition[]>(() => {
    const randomValue = createSeededRandom(91843)
    const definitions: InstanceDefinition[] = []

    WETLAND_ISLANDS.forEach((island, islandIndex) => {
      for (let reedIndex = 0; reedIndex < 82; reedIndex += 1) {
        const angle = randomValue() * Math.PI * 2
        const radialDistance = Math.sqrt(randomValue()) * 0.82
        const positionX = island.position[0] + Math.cos(angle) * island.scale[0] * radialDistance
        const positionZ = island.position[2] + Math.sin(angle) * island.scale[2] * radialDistance
        const reedHeight = 1.05 + randomValue() * 1.25
        definitions.push({
          position: [positionX, 0.25 + reedHeight / 2, positionZ],
          rotation: [(randomValue() - 0.5) * 0.1, 0, (randomValue() - 0.5) * 0.1],
          scale: [1, reedHeight, 1],
          color: new THREE.Color((reedIndex + islandIndex) % 3 === 0 ? '#77805c' : '#687552'),
        })
      }
    })

    return definitions
  }, [])

  const reedHeadDefinitions = useMemo<InstanceDefinition[]>(() => reedDefinitions.map(
    (reedDefinition, reedIndex) => ({
      position: [
        reedDefinition.position[0],
        0.32 + (reedDefinition.scale?.[1] ?? 1),
        reedDefinition.position[2],
      ],
      rotation: reedDefinition.rotation,
      scale: [0.75, 0.8 + (reedIndex % 4) * 0.08, 0.75],
      color: new THREE.Color(reedIndex % 3 === 0 ? '#807457' : '#71684f'),
    }),
  ), [reedDefinitions])

  const embankmentDefinitions = useMemo<InstanceDefinition[]>(() => {
    const definitions: InstanceDefinition[] = []
    for (let segmentIndex = 0; segmentIndex < 15; segmentIndex += 1) {
      const positionZ = -32 + segmentIndex * 4.6
      definitions.push(
        { position: [-37, 0.38, positionZ], scale: [2.4, 0.7, 4.2] },
        { position: [37, 0.38, positionZ], scale: [2.4, 0.7, 4.2] },
      )
    }
    return definitions
  }, [])

  const patrolNodeDefinitions = useMemo<InstanceDefinition[]>(() => [
    { position: [-27, 1.05, 3], color: new THREE.Color('#a2a878') },
    { position: [-3, 1.05, -2], color: new THREE.Color('#a2a878') },
    { position: [18, 1.05, 1], color: new THREE.Color('#a2a878') },
    { position: [32, 1.05, 8], color: new THREE.Color('#a2a878') },
  ], [])

  const channelGeometries = useMemo(() => [
    createChannelRibbon([
      [-42, 0.12, 26],
      [-25, 0.12, 18],
      [-9, 0.12, 22],
      [7, 0.12, 11],
      [22, 0.12, 6],
      [42, 0.12, 13],
    ], 8.5),
    createChannelRibbon([
      [-42, 0.13, -16],
      [-27, 0.13, -8],
      [-12, 0.13, -6],
      [4, 0.13, 1],
      [18, 0.13, -6],
      [42, 0.13, -3],
    ], 9.5),
    createChannelRibbon([
      [-9, 0.14, 36],
      [-5, 0.14, 22],
      [1, 0.14, 10],
      [4, 0.14, -5],
      [13, 0.14, -19],
      [18, 0.14, -36],
    ], 6.4),
  ], [])

  useEffect(() => () => {
    channelGeometries.forEach((channelGeometry) => channelGeometry.dispose())
  }, [channelGeometries])

  useInstancedMeshLayout(islandMeshReference, islandDefinitions)
  useInstancedMeshLayout(reedStemReference, reedDefinitions)
  useInstancedMeshLayout(reedHeadReference, reedHeadDefinitions)
  useInstancedMeshLayout(embankmentReference, embankmentDefinitions)
  useInstancedMeshLayout(patrolNodeReference, patrolNodeDefinitions)

  return (
    <group>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[84, 72]} />
        <meshStandardMaterial color="#303b37" metalness={0.02} roughness={0.98} />
      </mesh>

      {channelGeometries.map((channelGeometry, channelIndex) => (
        <mesh geometry={channelGeometry} key={channelIndex} receiveShadow>
          <meshStandardMaterial color="#263f42" metalness={0.2} roughness={0.32} />
        </mesh>
      ))}

      <instancedMesh
        args={[undefined, undefined, islandDefinitions.length]}
        count={islandDefinitions.length}
        receiveShadow
        ref={islandMeshReference}
      >
        <sphereGeometry args={[1, 18, 8]} />
        <meshStandardMaterial color="#4b5947" metalness={0.01} roughness={0.98} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, reedDefinitions.length]}
        count={reedDefinitions.length}
        ref={reedStemReference}
      >
        <cylinderGeometry args={[0.024, 0.034, 1, 5]} />
        <meshStandardMaterial color="#71805a" metalness={0} roughness={0.94} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, reedHeadDefinitions.length]}
        count={reedHeadDefinitions.length}
        ref={reedHeadReference}
      >
        <coneGeometry args={[0.12, 0.38, 5]} />
        <meshStandardMaterial color="#756b52" metalness={0} roughness={0.96} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, embankmentDefinitions.length]}
        castShadow
        count={embankmentDefinitions.length}
        receiveShadow
        ref={embankmentReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#596057" metalness={0.02} roughness={0.93} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, patrolNodeDefinitions.length]}
        count={patrolNodeDefinitions.length}
        ref={patrolNodeReference}
      >
        <cylinderGeometry args={[0.28, 0.42, 2.1, 8]} />
        <meshStandardMaterial color="#a2a878" emissive="#4c5036" emissiveIntensity={0.28} roughness={0.7} />
      </instancedMesh>
    </group>
  )
}

function createScenarioRouteCurve(scenarioId: DemoScenarioId): THREE.CatmullRomCurve3 {
  const routeControlPoints: Record<DemoScenarioId, readonly VectorTuple[]> = {
    recommended: [
      [-30, 5.5, 26],
      [-23, 6.5, 10],
      [-12, 6.8, -12],
      [2, 7.2, -22],
      [18, 7, -8],
      [30, 6.1, 16],
    ],
    reschedule: [
      [-34, 10.5, -12],
      [-21, 12, -7],
      [-7, 11.4, -12],
      [8, 12.6, 7],
      [22, 11.8, 10],
      [34, 10.8, 7],
    ],
    'no-window': [
      [-34, 3.8, -10],
      [-23, 4.5, -3],
      [-10, 4.7, 0],
      [4, 4.8, 3],
      [19, 4.4, 0],
      [34, 4, 8],
    ],
  }

  return new THREE.CatmullRomCurve3(
    routeControlPoints[scenarioId].map((routePoint) => new THREE.Vector3(...routePoint)),
  )
}

function RouteVisualization({
  scenarioId,
  routeState,
}: {
  scenarioId: DemoScenarioId
  routeState: RiskState
}) {
  const routeCurve = useMemo(() => createScenarioRouteCurve(scenarioId), [scenarioId])
  const routePoints = useMemo(() => routeCurve.getPoints(100).map(
    (routePoint) => routePoint.toArray() as [number, number, number],
  ), [routeCurve])
  const routeColor = ROUTE_COLORS[routeState]

  if (routeState === 'blocked') {
    const firstBlockedSegment = routePoints.slice(0, 20)
    const secondBlockedSegment = routePoints.slice(25, 38)
    const stopPosition = routeCurve.getPointAt(0.4).toArray() as [number, number, number]

    return (
      <group>
        <Line color={routeColor} lineWidth={2.2} points={firstBlockedSegment} transparent opacity={0.82} />
        <Line color={routeColor} lineWidth={2.2} points={secondBlockedSegment} transparent opacity={0.82} />
        <RouteStopMarker position={stopPosition} />
      </group>
    )
  }

  const routeIsDashed = routeState === 'caution' || routeState === 'unknown'
  return (
    <Line
      color={routeColor}
      dashed={routeIsDashed}
      dashScale={1}
      dashSize={routeState === 'caution' ? 0.9 : 0.65}
      gapSize={routeState === 'caution' ? 0.5 : 0.78}
      lineWidth={routeState === 'safe' ? 2.5 : 2.1}
      points={routePoints}
      transparent
      opacity={routeState === 'unknown' ? 0.66 : 0.9}
    />
  )
}

function RouteStopMarker({ position }: { position: VectorTuple }) {
  return (
    <group position={position} rotation={[0, -0.25, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[1.65, 1.65, 0.28, 8]} />
        <meshStandardMaterial color="#a94d48" emissive="#5c1f1d" emissiveIntensity={0.45} roughness={0.58} />
      </mesh>
      <mesh position={[0, 0, 0.19]} rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.28, 2.15, 0.12]} />
        <meshBasicMaterial color="#f0d8d2" />
      </mesh>
      <mesh position={[0, 0, 0.2]} rotation={[0, 0, -Math.PI / 4]}>
        <boxGeometry args={[0.28, 2.15, 0.12]} />
        <meshBasicMaterial color="#f0d8d2" />
      </mesh>
    </group>
  )
}

function SpatialRiskEvidence({
  scenarioId,
  riskPoint,
}: {
  scenarioId: DemoScenarioId
  riskPoint: RiskPoint | null
}) {
  const evidenceItems = riskPoint?.evidence.slice(0, 3) ?? []
  if (evidenceItems.length === 0) return null

  return (
    <SpatialRiskEvidenceInstances
      evidenceLocations={SCENARIO_EVIDENCE_LOCATIONS[scenarioId]}
      evidenceStates={evidenceItems.map((evidenceItem) => evidenceItem.outcome)}
    />
  )
}

function SpatialRiskEvidenceInstances({
  evidenceLocations,
  evidenceStates,
}: {
  evidenceLocations: readonly VectorTuple[]
  evidenceStates: readonly RiskState[]
}) {
  const postMeshReference = useRef<THREE.InstancedMesh>(null)
  const capMeshReference = useRef<THREE.InstancedMesh>(null)
  const ringMeshReference = useRef<THREE.InstancedMesh>(null)

  const postDefinitions = useMemo<InstanceDefinition[]>(() => evidenceStates.map(
    (evidenceState, evidenceIndex) => {
      const evidenceLocation = evidenceLocations[evidenceIndex]
      if (!evidenceLocation) throw new Error('Risk evidence location is missing.')
      return {
        position: [evidenceLocation[0], evidenceLocation[1] + 1.5, evidenceLocation[2]],
        scale: [1, 3, 1],
        color: new THREE.Color(ROUTE_COLORS[evidenceState]),
      }
    },
  ), [evidenceLocations, evidenceStates])

  const capDefinitions = useMemo<InstanceDefinition[]>(() => evidenceStates.map(
    (evidenceState, evidenceIndex) => {
      const evidenceLocation = evidenceLocations[evidenceIndex]
      if (!evidenceLocation) throw new Error('Risk evidence location is missing.')
      return {
        position: [evidenceLocation[0], evidenceLocation[1] + 3.35, evidenceLocation[2]],
        color: new THREE.Color(ROUTE_COLORS[evidenceState]),
      }
    },
  ), [evidenceLocations, evidenceStates])

  const ringDefinitions = useMemo<InstanceDefinition[]>(() => evidenceStates.map(
    (evidenceState, evidenceIndex) => {
      const evidenceLocation = evidenceLocations[evidenceIndex]
      if (!evidenceLocation) throw new Error('Risk evidence location is missing.')
      return {
        position: [evidenceLocation[0], evidenceLocation[1] + 0.12, evidenceLocation[2]],
        rotation: [-Math.PI / 2, 0, 0],
        color: new THREE.Color(ROUTE_COLORS[evidenceState]),
      }
    },
  ), [evidenceLocations, evidenceStates])

  useInstancedMeshLayout(postMeshReference, postDefinitions)
  useInstancedMeshLayout(capMeshReference, capDefinitions)
  useInstancedMeshLayout(ringMeshReference, ringDefinitions)

  return (
    <group>
      <instancedMesh
        args={[undefined, undefined, postDefinitions.length]}
        count={postDefinitions.length}
        ref={postMeshReference}
      >
        <cylinderGeometry args={[0.035, 0.065, 1, 6]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        args={[undefined, undefined, capDefinitions.length]}
        count={capDefinitions.length}
        ref={capMeshReference}
      >
        <octahedronGeometry args={[0.42, 0]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        args={[undefined, undefined, ringDefinitions.length]}
        count={ringDefinitions.length}
        ref={ringMeshReference}
      >
        <torusGeometry args={[0.75, 0.07, 6, 20]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} transparent opacity={0.82} />
      </instancedMesh>
    </group>
  )
}

export function IndustrySceneAssets({
  isActive = true,
  scenarioId,
  riskPoint,
  routeState,
  showRoute = true,
  windSpeed,
}: IndustrySceneAssetsProps) {
  return (
    <group>
      {scenarioId === 'recommended' && <SolarPanelField />}
      {scenarioId === 'reschedule' && <WindFarm isActive={isActive} windSpeed={windSpeed} />}
      {scenarioId === 'no-window' && <WetlandPatrolArea />}
      <SpatialRiskEvidence riskPoint={riskPoint} scenarioId={scenarioId} />
      {showRoute ? <RouteVisualization routeState={routeState} scenarioId={scenarioId} /> : null}
    </group>
  )
}
