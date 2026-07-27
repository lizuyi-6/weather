import { Line } from '@react-three/drei'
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

interface ContinuousCityWorldProps {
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

const CITY_ROAD_SPACING = 52
const CITY_RIVER_WIDTH = 22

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

function isNearDistrict(positionX: number, positionZ: number): boolean {
  return CITY_DISTRICTS.some((district) => {
    const distanceX = positionX - district.position[0]
    const distanceZ = positionZ - district.position[2]
    return Math.hypot(distanceX, distanceZ) < 72
  })
}

function isNearRoad(positionX: number, positionZ: number): boolean {
  const distanceToVerticalRoad = Math.abs(
    positionX - Math.round(positionX / CITY_ROAD_SPACING) * CITY_ROAD_SPACING,
  )
  const distanceToHorizontalRoad = Math.abs(
    positionZ - Math.round(positionZ / CITY_ROAD_SPACING) * CITY_ROAD_SPACING,
  )
  return distanceToVerticalRoad < 8 || distanceToHorizontalRoad < 8
}

function useCityInstanceLayout(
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

function createCityBuildingDefinitions(
  quality: Exclude<SandboxQuality, 'static'>,
): CityInstanceDefinition[] {
  const randomValue = createSeededRandom(20260726)
  const buildingDefinitions: CityInstanceDefinition[] = []
  const buildingSpacing = quality === 'high' ? 15 : quality === 'medium' ? 19 : 25

  for (
    let positionX = -CITY_WORLD_SIZE.width / 2 + 18;
    positionX < CITY_WORLD_SIZE.width / 2 - 18;
    positionX += buildingSpacing
  ) {
    for (
      let positionZ = -CITY_WORLD_SIZE.depth / 2 + 18;
      positionZ < CITY_WORLD_SIZE.depth / 2 - 18;
      positionZ += buildingSpacing
    ) {
      const jitteredPositionX = positionX + (randomValue() - 0.5) * buildingSpacing * 0.36
      const jitteredPositionZ = positionZ + (randomValue() - 0.5) * buildingSpacing * 0.36
      const riverDistance = Math.abs(jitteredPositionZ - getRiverCenterPosition(jitteredPositionX))

      if (
        isNearDistrict(jitteredPositionX, jitteredPositionZ)
        || isNearRoad(jitteredPositionX, jitteredPositionZ)
        || riverDistance < CITY_RIVER_WIDTH + 11
        || randomValue() < 0.15
      ) {
        continue
      }

      const distanceFromCityCore = Math.hypot(jitteredPositionX + 24, jitteredPositionZ + 12)
      const coreHeightBoost = Math.max(0, 24 - distanceFromCityCore * 0.09)
      const buildingHeight = 5 + randomValue() * 18 + coreHeightBoost
      const buildingWidth = 6 + randomValue() * Math.max(3, buildingSpacing * 0.34)
      const buildingDepth = 6 + randomValue() * Math.max(3, buildingSpacing * 0.34)
      const colorVariant = Math.floor(randomValue() * 4)
      const buildingColors = ['#344447', '#3d4d4f', '#465759', '#526260']

      buildingDefinitions.push({
        position: [jitteredPositionX, buildingHeight / 2 + 0.18, jitteredPositionZ],
        scale: [buildingWidth, buildingHeight, buildingDepth],
        rotation: [0, (randomValue() - 0.5) * 0.08, 0],
        color: new THREE.Color(buildingColors[colorVariant] ?? buildingColors[0]),
      })
    }
  }

  return buildingDefinitions
}

function createRoadDefinitions(): CityInstanceDefinition[] {
  const roadDefinitions: CityInstanceDefinition[] = []

  for (let positionX = -260; positionX <= 260; positionX += CITY_ROAD_SPACING) {
    roadDefinitions.push({
      position: [positionX, 0.13, 0],
      scale: [9, 0.18, CITY_WORLD_SIZE.depth - 20],
    })
  }

  for (let positionZ = -182; positionZ <= 182; positionZ += CITY_ROAD_SPACING) {
    roadDefinitions.push({
      position: [0, 0.14, positionZ],
      scale: [CITY_WORLD_SIZE.width - 20, 0.18, 9],
    })
  }

  return roadDefinitions
}

function createBridgeDefinitions(): CityInstanceDefinition[] {
  return [-260, -208, -156, -104, -52, 0, 52, 104, 156, 208, 260].map((positionX) => ({
    position: [positionX, 0.38, getRiverCenterPosition(positionX)],
    scale: [11, 0.5, CITY_RIVER_WIDTH * 2.2],
  }))
}

function createRiverGeometry(): THREE.BufferGeometry {
  const riverSegmentCount = 96
  const positions: number[] = []
  const triangleIndexes: number[] = []

  for (let riverIndex = 0; riverIndex <= riverSegmentCount; riverIndex += 1) {
    const positionX = -CITY_WORLD_SIZE.width / 2
      + (riverIndex / riverSegmentCount) * CITY_WORLD_SIZE.width
    const riverCenterPositionZ = getRiverCenterPosition(positionX)
    positions.push(
      positionX,
      0.2,
      riverCenterPositionZ - CITY_RIVER_WIDTH,
      positionX,
      0.2,
      riverCenterPositionZ + CITY_RIVER_WIDTH,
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

function CityBase({ quality }: { quality: Exclude<SandboxQuality, 'static'> }) {
  const buildingMeshReference = useRef<THREE.InstancedMesh>(null)
  const roadMeshReference = useRef<THREE.InstancedMesh>(null)
  const bridgeMeshReference = useRef<THREE.InstancedMesh>(null)
  const buildingDefinitions = useMemo(() => createCityBuildingDefinitions(quality), [quality])
  const roadDefinitions = useMemo(createRoadDefinitions, [])
  const bridgeDefinitions = useMemo(createBridgeDefinitions, [])
  const riverGeometry = useMemo(createRiverGeometry, [])

  useCityInstanceLayout(buildingMeshReference, buildingDefinitions)
  useCityInstanceLayout(roadMeshReference, roadDefinitions)
  useCityInstanceLayout(bridgeMeshReference, bridgeDefinitions)

  useEffect(() => () => riverGeometry.dispose(), [riverGeometry])

  const ringRoadPoints = useMemo<WorldVectorTuple[]>(() => {
    return Array.from({ length: 73 }, (_, pointIndex) => {
      const ringAngle = (pointIndex / 72) * Math.PI * 2
      return [
        Math.cos(ringAngle) * 238,
        0.42,
        Math.sin(ringAngle) * 164,
      ]
    })
  }, [])

  return (
    <group>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[CITY_WORLD_SIZE.width + 44, CITY_WORLD_SIZE.depth + 44]} />
        <meshStandardMaterial color="#25322f" metalness={0.01} roughness={0.99} />
      </mesh>

      <mesh geometry={riverGeometry} receiveShadow>
        <meshStandardMaterial color="#29484a" metalness={0.18} roughness={0.38} />
      </mesh>

      <instancedMesh
        args={[undefined, undefined, roadDefinitions.length]}
        count={roadDefinitions.length}
        receiveShadow
        ref={roadMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#353f3e" metalness={0.05} roughness={0.9} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, bridgeDefinitions.length]}
        count={bridgeDefinitions.length}
        receiveShadow
        ref={bridgeMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#56605e" metalness={0.14} roughness={0.78} />
      </instancedMesh>

      <instancedMesh
        args={[undefined, undefined, buildingDefinitions.length]}
        castShadow={quality === 'high'}
        count={buildingDefinitions.length}
        receiveShadow={quality !== 'low'}
        ref={buildingMeshReference}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#3e4d4f" metalness={0.05} roughness={0.88} />
      </instancedMesh>

      <Line
        color="#6f827e"
        lineWidth={1.25}
        opacity={0.46}
        points={ringRoadPoints}
        transparent
      />

      <CityCoreLandmarks />
    </group>
  )
}

function CityCoreLandmarks() {
  return (
    <group position={[-20, 0.2, -18]}>
      <mesh castShadow position={[0, 22, 0]}>
        <cylinderGeometry args={[4.2, 7.4, 44, 12]} />
        <meshStandardMaterial color="#687a77" metalness={0.18} roughness={0.58} />
      </mesh>
      <mesh position={[0, 47, 0]}>
        <coneGeometry args={[7.5, 10, 12]} />
        <meshStandardMaterial color="#7f928d" metalness={0.24} roughness={0.48} />
      </mesh>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[22, 29, 48]} />
        <meshStandardMaterial color="#465754" metalness={0.04} roughness={0.9} />
      </mesh>
      <Line
        color="#7c948d"
        dashed
        dashSize={5}
        gapSize={4}
        lineWidth={1.2}
        opacity={0.5}
        points={[
          [-70, 18, -12],
          [-24, 38, -18],
          [42, 28, -6],
          [102, 20, 15],
        ]}
        transparent
      />
    </group>
  )
}

function DistrictFootprint({
  scenarioId,
  isActive,
}: {
  scenarioId: DemoScenarioId
  isActive: boolean
}) {
  const district = getCityDistrict(scenarioId)
  const districtColor = scenarioId === 'recommended'
    ? '#668d80'
    : scenarioId === 'reschedule'
      ? '#8f8061'
      : '#5d8582'

  return (
    <group position={district.position}>
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[53, 57, 48]} />
        <meshBasicMaterial
          color={isActive ? '#b7cbc4' : districtColor}
          opacity={isActive ? 0.72 : 0.28}
          transparent
        />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[57, 48]} />
        <meshBasicMaterial color={districtColor} opacity={isActive ? 0.08 : 0.035} transparent />
      </mesh>
      <mesh position={[0, 8, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 16, 6]} />
        <meshBasicMaterial color={isActive ? '#d6e4df' : '#73847f'} transparent opacity={0.65} />
      </mesh>
      <mesh position={[0, 16.4, 0]}>
        <octahedronGeometry args={[1.4, 0]} />
        <meshBasicMaterial color={isActive ? '#d6e4df' : districtColor} />
      </mesh>
    </group>
  )
}

function CityAirCorridorNetwork({ activeScenarioId }: { activeScenarioId: DemoScenarioId }) {
  const activeDistrict = getCityDistrict(activeScenarioId)
  const corridorHub: WorldVectorTuple = [-20, 26, -18]

  return (
    <group>
      {CITY_DISTRICTS.map((district) => (
        <Line
          color={district.scenarioId === activeScenarioId ? '#88aaa0' : '#657873'}
          dashed
          dashSize={4}
          gapSize={3}
          key={district.scenarioId}
          lineWidth={district.scenarioId === activeScenarioId ? 1.8 : 1.1}
          opacity={district.scenarioId === activeScenarioId ? 0.72 : 0.32}
          points={[
            corridorHub,
            [district.position[0] * 0.52, 31, district.position[2] * 0.52],
            [district.position[0], 18, district.position[2]],
          ]}
          transparent
        />
      ))}
      <mesh position={[activeDistrict.position[0], 18, activeDistrict.position[2]]}>
        <sphereGeometry args={[2.2, 12, 8]} />
        <meshBasicMaterial color="#a9c2ba" opacity={0.82} transparent />
      </mesh>
    </group>
  )
}

export function ContinuousCityWorld({
  activeScenarioId,
  activeRiskPoint,
  activeRouteState,
  activeWindSpeed,
  quality,
}: ContinuousCityWorldProps) {
  return (
    <group>
      <CityBase quality={quality} />
      <CityAirCorridorNetwork activeScenarioId={activeScenarioId} />

      {CITY_DISTRICTS.map((district) => {
        const districtIsActive = district.scenarioId === activeScenarioId

        return (
          <group key={district.scenarioId}>
            <DistrictFootprint isActive={districtIsActive} scenarioId={district.scenarioId} />
            <group position={district.position}>
              <IndustrySceneAssets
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
