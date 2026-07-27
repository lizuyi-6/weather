import { RoundedBox } from '@react-three/drei'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import * as THREE from 'three'
import type { SandboxQuality } from '../hooks/useSandboxCapability'

type VectorTuple = readonly [number, number, number]

interface InstancedBuildingElement {
  position: VectorTuple
  rotation?: VectorTuple
  scale: VectorTuple
  color?: THREE.Color
}

interface TowerSegmentDefinition {
  startHeight: number
  floorCount: number
  width: number
  depth: number
  frontBayCount: number
  sideBayCount: number
}

interface TowerFacadeDefinitions {
  glassPanels: InstancedBuildingElement[]
  warmOfficePanels: InstancedBuildingElement[]
  coolOfficePanels: InstancedBuildingElement[]
  facadeMullions: InstancedBuildingElement[]
  floorBands: InstancedBuildingElement[]
}

interface DetailedCommandTowerProps {
  quality: Exclude<SandboxQuality, 'static'>
}

const FLOOR_HEIGHT = 3.4
const PANEL_DEPTH = 0.16
const GLASS_PANEL_COLORS = ['#517581', '#5d8089', '#456875', '#698a90'] as const
const WARM_OFFICE_COLORS = ['#e8c58d', '#dcae6e', '#f0d5a3'] as const
const COOL_OFFICE_COLORS = ['#9ed7da', '#83c0cb', '#b6e2de'] as const

function createSeededRandom(seed: number): () => number {
  let currentSeed = seed >>> 0

  return () => {
    currentSeed = (currentSeed * 1664525 + 1013904223) >>> 0
    return currentSeed / 4294967296
  }
}

function useInstancedBuildingLayout(
  meshReference: RefObject<THREE.InstancedMesh | null>,
  buildingElements: readonly InstancedBuildingElement[],
): void {
  useLayoutEffect(() => {
    const instancedMesh = meshReference.current
    if (!instancedMesh) return

    const transformationObject = new THREE.Object3D()

    buildingElements.forEach((buildingElement, buildingElementIndex) => {
      transformationObject.position.set(...buildingElement.position)
      transformationObject.rotation.set(...(buildingElement.rotation ?? [0, 0, 0]))
      transformationObject.scale.set(...buildingElement.scale)
      transformationObject.updateMatrix()
      instancedMesh.setMatrixAt(buildingElementIndex, transformationObject.matrix)

      if (buildingElement.color) {
        instancedMesh.setColorAt(buildingElementIndex, buildingElement.color)
      }
    })

    instancedMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instancedMesh.instanceMatrix.needsUpdate = true

    if (instancedMesh.instanceColor) {
      instancedMesh.instanceColor.needsUpdate = true
    }

    instancedMesh.computeBoundingBox()
    instancedMesh.computeBoundingSphere()
  }, [buildingElements, meshReference])
}

function getTowerSegmentDefinitions(
  quality: Exclude<SandboxQuality, 'static'>,
): readonly TowerSegmentDefinition[] {
  const bayDensityReduction = quality === 'high' ? 0 : quality === 'medium' ? 1 : 3

  return [
    {
      startHeight: 10,
      floorCount: 10,
      width: 29,
      depth: 23,
      frontBayCount: Math.max(5, 9 - bayDensityReduction),
      sideBayCount: Math.max(4, 7 - bayDensityReduction),
    },
    {
      startHeight: 44,
      floorCount: 10,
      width: 25,
      depth: 20,
      frontBayCount: Math.max(5, 8 - bayDensityReduction),
      sideBayCount: Math.max(4, 6 - bayDensityReduction),
    },
    {
      startHeight: 78,
      floorCount: 7,
      width: 21,
      depth: 17,
      frontBayCount: Math.max(4, 7 - bayDensityReduction),
      sideBayCount: Math.max(3, 5 - bayDensityReduction),
    },
  ]
}

function addFacadePanel(
  panelCollection: TowerFacadeDefinitions,
  panelDefinition: InstancedBuildingElement,
  randomValue: () => number,
): void {
  const officeIsLit = randomValue() > 0.76

  if (!officeIsLit) {
    panelCollection.glassPanels.push({
      ...panelDefinition,
      color: new THREE.Color(
        GLASS_PANEL_COLORS[Math.floor(randomValue() * GLASS_PANEL_COLORS.length)]
          ?? GLASS_PANEL_COLORS[0],
      ),
    })
    return
  }

  const officeUsesWarmLight = randomValue() > 0.34
  const officePalette = officeUsesWarmLight ? WARM_OFFICE_COLORS : COOL_OFFICE_COLORS
  const litPanelDefinition = {
    ...panelDefinition,
    color: new THREE.Color(
      officePalette[Math.floor(randomValue() * officePalette.length)] ?? officePalette[0],
    ),
  }

  if (officeUsesWarmLight) {
    panelCollection.warmOfficePanels.push(litPanelDefinition)
  } else {
    panelCollection.coolOfficePanels.push(litPanelDefinition)
  }
}

function createTowerFacadeDefinitions(
  towerSegments: readonly TowerSegmentDefinition[],
): TowerFacadeDefinitions {
  const randomValue = createSeededRandom(867421)
  const facadeDefinitions: TowerFacadeDefinitions = {
    glassPanels: [],
    warmOfficePanels: [],
    coolOfficePanels: [],
    facadeMullions: [],
    floorBands: [],
  }

  towerSegments.forEach((towerSegment) => {
    const segmentHeight = towerSegment.floorCount * FLOOR_HEIGHT
    const frontPanelWidth = (towerSegment.width - 1.6) / towerSegment.frontBayCount
    const sidePanelWidth = (towerSegment.depth - 1.6) / towerSegment.sideBayCount
    const panelHeight = FLOOR_HEIGHT - 0.54
    const frontUsableWidth = frontPanelWidth * towerSegment.frontBayCount
    const sideUsableWidth = sidePanelWidth * towerSegment.sideBayCount

    for (let floorIndex = 0; floorIndex < towerSegment.floorCount; floorIndex += 1) {
      const panelPositionY = towerSegment.startHeight
        + floorIndex * FLOOR_HEIGHT
        + FLOOR_HEIGHT / 2

      for (let frontBayIndex = 0; frontBayIndex < towerSegment.frontBayCount; frontBayIndex += 1) {
        const panelPositionX = -frontUsableWidth / 2
          + frontPanelWidth / 2
          + frontBayIndex * frontPanelWidth

        addFacadePanel(facadeDefinitions, {
          position: [panelPositionX, panelPositionY, towerSegment.depth / 2 + PANEL_DEPTH / 2],
          scale: [frontPanelWidth - 0.22, panelHeight, PANEL_DEPTH],
        }, randomValue)
        addFacadePanel(facadeDefinitions, {
          position: [panelPositionX, panelPositionY, -towerSegment.depth / 2 - PANEL_DEPTH / 2],
          scale: [frontPanelWidth - 0.22, panelHeight, PANEL_DEPTH],
        }, randomValue)
      }

      for (let sideBayIndex = 0; sideBayIndex < towerSegment.sideBayCount; sideBayIndex += 1) {
        const panelPositionZ = -sideUsableWidth / 2
          + sidePanelWidth / 2
          + sideBayIndex * sidePanelWidth

        addFacadePanel(facadeDefinitions, {
          position: [towerSegment.width / 2 + PANEL_DEPTH / 2, panelPositionY, panelPositionZ],
          rotation: [0, Math.PI / 2, 0],
          scale: [sidePanelWidth - 0.22, panelHeight, PANEL_DEPTH],
        }, randomValue)
        addFacadePanel(facadeDefinitions, {
          position: [-towerSegment.width / 2 - PANEL_DEPTH / 2, panelPositionY, panelPositionZ],
          rotation: [0, Math.PI / 2, 0],
          scale: [sidePanelWidth - 0.22, panelHeight, PANEL_DEPTH],
        }, randomValue)
      }

      facadeDefinitions.floorBands.push({
        position: [0, towerSegment.startHeight + floorIndex * FLOOR_HEIGHT, 0],
        scale: [towerSegment.width + 0.5, 0.16, towerSegment.depth + 0.5],
      })
    }

    for (let frontMullionIndex = 0; frontMullionIndex <= towerSegment.frontBayCount; frontMullionIndex += 1) {
      const mullionPositionX = -frontUsableWidth / 2 + frontMullionIndex * frontPanelWidth

      facadeDefinitions.facadeMullions.push(
        {
          position: [mullionPositionX, towerSegment.startHeight + segmentHeight / 2, towerSegment.depth / 2 + 0.18],
          scale: [0.13, segmentHeight, 0.24],
        },
        {
          position: [mullionPositionX, towerSegment.startHeight + segmentHeight / 2, -towerSegment.depth / 2 - 0.18],
          scale: [0.13, segmentHeight, 0.24],
        },
      )
    }

    for (let sideMullionIndex = 0; sideMullionIndex <= towerSegment.sideBayCount; sideMullionIndex += 1) {
      const mullionPositionZ = -sideUsableWidth / 2 + sideMullionIndex * sidePanelWidth

      facadeDefinitions.facadeMullions.push(
        {
          position: [towerSegment.width / 2 + 0.18, towerSegment.startHeight + segmentHeight / 2, mullionPositionZ],
          rotation: [0, Math.PI / 2, 0],
          scale: [0.13, segmentHeight, 0.24],
        },
        {
          position: [-towerSegment.width / 2 - 0.18, towerSegment.startHeight + segmentHeight / 2, mullionPositionZ],
          rotation: [0, Math.PI / 2, 0],
          scale: [0.13, segmentHeight, 0.24],
        },
      )
    }
  })

  return facadeDefinitions
}

function createPodiumColumnDefinitions(): InstancedBuildingElement[] {
  return Array.from({ length: 9 }, (_, columnIndex) => ({
    position: [-16 + columnIndex * 4, 4.3, 13.6] as VectorTuple,
    scale: [0.38, 7.1, 0.38] as VectorTuple,
  }))
}

function createEntranceDoorDefinitions(): InstancedBuildingElement[] {
  return Array.from({ length: 6 }, (_, doorIndex) => ({
    position: [-6.25 + doorIndex * 2.5, 2.7, 13.17] as VectorTuple,
    scale: [2.18, 4.9, 0.14] as VectorTuple,
    color: new THREE.Color(doorIndex % 2 === 0 ? '#688c95' : '#50747e'),
  }))
}

function createMechanicalLouverDefinitions(): InstancedBuildingElement[] {
  const louverDefinitions: InstancedBuildingElement[] = []

  for (let louverIndex = 0; louverIndex < 10; louverIndex += 1) {
    const louverPositionY = 104.6 + louverIndex * 0.48
    louverDefinitions.push(
      {
        position: [0, louverPositionY, 7.66],
        scale: [18.2, 0.14, 0.18],
      },
      {
        position: [0, louverPositionY, -7.66],
        scale: [18.2, 0.14, 0.18],
      },
    )
  }

  return louverDefinitions
}

function createRooftopEquipmentDefinitions(): InstancedBuildingElement[] {
  return [
    { position: [-5.4, 109.3, -2.9], scale: [3.2, 2.1, 2.4] },
    { position: [0, 109.3, -2.9], scale: [3.2, 2.1, 2.4] },
    { position: [5.4, 109.3, -2.9], scale: [3.2, 2.1, 2.4] },
    { position: [-3.2, 109.1, 2.7], scale: [2.2, 1.7, 2.2] },
    { position: [3.2, 109.1, 2.7], scale: [2.2, 1.7, 2.2] },
  ]
}

function CommandTowerPlaza() {
  const podiumColumnReference = useRef<THREE.InstancedMesh>(null)
  const entranceDoorReference = useRef<THREE.InstancedMesh>(null)
  const podiumColumnDefinitions = useMemo(() => createPodiumColumnDefinitions(), [])
  const entranceDoorDefinitions = useMemo(() => createEntranceDoorDefinitions(), [])

  useInstancedBuildingLayout(podiumColumnReference, podiumColumnDefinitions)
  useInstancedBuildingLayout(entranceDoorReference, entranceDoorDefinitions)

  return (
    <group>
      <mesh position={[0, 0.08, 1]} receiveShadow>
        <boxGeometry args={[62, 0.16, 44]} />
        <meshStandardMaterial color="#89908b" metalness={0} roughness={0.92} />
      </mesh>
      {[0, 1, 2].map((stepIndex) => (
        <mesh key={stepIndex} position={[0, 0.22 + stepIndex * 0.16, 18.5 - stepIndex * 0.85]} receiveShadow>
          <boxGeometry args={[32 - stepIndex * 1.2, 0.16, 4.2 - stepIndex * 0.7]} />
          <meshStandardMaterial color="#aeb1aa" metalness={0} roughness={0.88} />
        </mesh>
      ))}
      <RoundedBox args={[46, 8.6, 27]} castShadow position={[0, 4.65, 0]} radius={1.1} receiveShadow smoothness={4}>
        <meshPhysicalMaterial clearcoat={0.08} color="#68777a" metalness={0} roughness={0.64} />
      </RoundedBox>
      <RoundedBox args={[22, 10.4, 18]} castShadow position={[31, 5.55, -3.5]} radius={1.2} receiveShadow smoothness={4}>
        <meshStandardMaterial color="#788586" metalness={0} roughness={0.58} />
      </RoundedBox>
      <mesh castShadow position={[23.5, 11.2, -3.5]} receiveShadow>
        <boxGeometry args={[11, 4.4, 5.2]} />
        <meshPhysicalMaterial clearcoat={0.72} color="#668a92" metalness={0} roughness={0.22} />
      </mesh>
      <instancedMesh
        args={[undefined, undefined, podiumColumnDefinitions.length]}
        castShadow
        count={podiumColumnDefinitions.length}
        ref={podiumColumnReference}
      >
        <cylinderGeometry args={[1, 1, 1, 12]} />
        <meshStandardMaterial color="#b8b9b2" metalness={0.18} roughness={0.46} />
      </instancedMesh>
      <instancedMesh
        args={[undefined, undefined, entranceDoorDefinitions.length]}
        count={entranceDoorDefinitions.length}
        ref={entranceDoorReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshPhysicalMaterial clearcoat={0.8} color="#ffffff" metalness={0} roughness={0.18} />
      </instancedMesh>
      <mesh castShadow position={[0, 8.45, 16.1]} receiveShadow>
        <boxGeometry args={[25, 0.42, 5.4]} />
        <meshStandardMaterial color="#697678" metalness={0.34} roughness={0.38} />
      </mesh>
      <mesh position={[-15, 9.05, -2]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[5.6, 48]} />
        <meshStandardMaterial color="#354748" metalness={0.06} roughness={0.82} />
      </mesh>
      <mesh position={[-15, 9.09, -2]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[4.45, 4.75, 48]} />
        <meshBasicMaterial color="#a9d9d1" opacity={0.82} toneMapped={false} transparent />
      </mesh>
      <mesh position={[-16.15, 9.13, -2]}>
        <boxGeometry args={[0.34, 0.08, 4.1]} />
        <meshBasicMaterial color="#a9d9d1" toneMapped={false} />
      </mesh>
      <mesh position={[-13.85, 9.13, -2]}>
        <boxGeometry args={[0.34, 0.08, 4.1]} />
        <meshBasicMaterial color="#a9d9d1" toneMapped={false} />
      </mesh>
      <mesh position={[-15, 9.13, -2]}>
        <boxGeometry args={[2.3, 0.08, 0.34]} />
        <meshBasicMaterial color="#a9d9d1" toneMapped={false} />
      </mesh>
    </group>
  )
}

function CommandTowerFacade({ quality }: DetailedCommandTowerProps) {
  const glassPanelReference = useRef<THREE.InstancedMesh>(null)
  const warmOfficePanelReference = useRef<THREE.InstancedMesh>(null)
  const coolOfficePanelReference = useRef<THREE.InstancedMesh>(null)
  const facadeMullionReference = useRef<THREE.InstancedMesh>(null)
  const floorBandReference = useRef<THREE.InstancedMesh>(null)
  const towerSegments = useMemo(() => getTowerSegmentDefinitions(quality), [quality])
  const facadeDefinitions = useMemo(
    () => createTowerFacadeDefinitions(towerSegments),
    [towerSegments],
  )

  useInstancedBuildingLayout(glassPanelReference, facadeDefinitions.glassPanels)
  useInstancedBuildingLayout(warmOfficePanelReference, facadeDefinitions.warmOfficePanels)
  useInstancedBuildingLayout(coolOfficePanelReference, facadeDefinitions.coolOfficePanels)
  useInstancedBuildingLayout(facadeMullionReference, facadeDefinitions.facadeMullions)
  useInstancedBuildingLayout(floorBandReference, facadeDefinitions.floorBands)

  return (
    <group>
      {towerSegments.map((towerSegment) => {
        const segmentHeight = towerSegment.floorCount * FLOOR_HEIGHT

        return (
          <RoundedBox
            args={[towerSegment.width, segmentHeight, towerSegment.depth]}
            castShadow={quality !== 'low'}
            key={towerSegment.startHeight}
            position={[0, towerSegment.startHeight + segmentHeight / 2, 0]}
            radius={0.8}
            receiveShadow
            smoothness={3}
          >
            <meshStandardMaterial color="#28383d" metalness={0.08} roughness={0.58} />
          </RoundedBox>
        )
      })}

      <instancedMesh
        args={[undefined, undefined, facadeDefinitions.glassPanels.length]}
        count={facadeDefinitions.glassPanels.length}
        ref={glassPanelReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshPhysicalMaterial
          clearcoat={0.86}
          clearcoatRoughness={0.16}
          color="#ffffff"
          metalness={0}
          roughness={0.24}
        />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, facadeDefinitions.warmOfficePanels.length]}
        count={facadeDefinitions.warmOfficePanels.length}
        ref={warmOfficePanelReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#ffffff" opacity={0.9} toneMapped={false} transparent />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, facadeDefinitions.coolOfficePanels.length]}
        count={facadeDefinitions.coolOfficePanels.length}
        ref={coolOfficePanelReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#ffffff" opacity={0.78} toneMapped={false} transparent />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, facadeDefinitions.facadeMullions.length]}
        castShadow={quality === 'high'}
        count={facadeDefinitions.facadeMullions.length}
        ref={facadeMullionReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#263438" metalness={0.56} roughness={0.38} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, facadeDefinitions.floorBands.length]}
        count={facadeDefinitions.floorBands.length}
        ref={floorBandReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#879397" metalness={0.28} roughness={0.48} />
      </instancedMesh>
    </group>
  )
}

function CommandTowerCrown({ quality }: DetailedCommandTowerProps) {
  const mechanicalLouverReference = useRef<THREE.InstancedMesh>(null)
  const rooftopEquipmentReference = useRef<THREE.InstancedMesh>(null)
  const mechanicalLouverDefinitions = useMemo(() => createMechanicalLouverDefinitions(), [])
  const rooftopEquipmentDefinitions = useMemo(() => createRooftopEquipmentDefinitions(), [])

  useInstancedBuildingLayout(mechanicalLouverReference, mechanicalLouverDefinitions)
  useInstancedBuildingLayout(rooftopEquipmentReference, rooftopEquipmentDefinitions)

  return (
    <group>
      <RoundedBox args={[18, 6, 15]} castShadow position={[0, 105.2, 0]} radius={0.9} receiveShadow smoothness={3}>
        <meshStandardMaterial color="#536166" metalness={0.22} roughness={0.48} />
      </RoundedBox>
      <instancedMesh
        args={[undefined, undefined, mechanicalLouverDefinitions.length]}
        count={mechanicalLouverDefinitions.length}
        ref={mechanicalLouverReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#a0aaab" metalness={0.54} roughness={0.42} />
      </instancedMesh>
      <instancedMesh
        args={[undefined, undefined, rooftopEquipmentDefinitions.length]}
        castShadow={quality === 'high'}
        count={rooftopEquipmentDefinitions.length}
        ref={rooftopEquipmentReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#6e797a" metalness={0.38} roughness={0.5} />
      </instancedMesh>
      <mesh castShadow position={[0, 115.4, 0]}>
        <cylinderGeometry args={[0.3, 0.72, 11.2, 10]} />
        <meshStandardMaterial color="#84908f" metalness={0.68} roughness={0.34} />
      </mesh>
      <mesh position={[0, 121.25, 0]}>
        <sphereGeometry args={[0.72, 16, 10]} />
        <meshBasicMaterial color="#f18373" toneMapped={false} />
      </mesh>
      <mesh position={[0, 114.4, 0]}>
        <torusGeometry args={[3.6, 0.12, 8, 48]} />
        <meshBasicMaterial color="#8ed5d0" opacity={0.76} toneMapped={false} transparent />
      </mesh>
    </group>
  )
}

export function DetailedCommandTower({ quality }: DetailedCommandTowerProps) {
  return (
    <group>
      <CommandTowerPlaza />
      <CommandTowerFacade quality={quality} />
      <CommandTowerCrown quality={quality} />
    </group>
  )
}
