import React, { Component, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Icosahedron, Torus } from '@react-three/drei';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';

export type EngineCoreState = 'ready' | 'running' | 'cloud' | 'error';

export interface HybridEngineCore3DProps {
  state: EngineCoreState;
  label: string;
}

const STATE_THEME: Record<
  EngineCoreState,
  {
    coreColor: string;
    emissive: string;
    ringColor: string;
    wireframeOnly: boolean;
    speed: number;
    pulseAmp: number;
  }
> = {
  ready: {
    coreColor: '#22d3ee',
    emissive: '#0891b2',
    ringColor: '#38bdf8',
    wireframeOnly: false,
    speed: 0.55,
    pulseAmp: 0.04
  },
  running: {
    coreColor: '#38bdf8',
    emissive: '#0284c7',
    ringColor: '#7dd3fc',
    wireframeOnly: false,
    speed: 2.1,
    pulseAmp: 0.1
  },
  cloud: {
    coreColor: '#818cf8',
    emissive: '#4f46e5',
    ringColor: '#38bdf8',
    wireframeOnly: false,
    speed: 2.4,
    pulseAmp: 0.11
  },
  error: {
    coreColor: '#f59e0b',
    emissive: '#e11d48',
    ringColor: '#fb7185',
    wireframeOnly: true,
    speed: 1.15,
    pulseAmp: 0.08
  }
};

function canUseWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    return Boolean(gl);
  } catch {
    return false;
  }
}

interface CoreErrorBoundaryProps {
  fallback: React.ReactNode;
  children: React.ReactNode;
}

class CoreErrorBoundary extends Component<CoreErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface NeuralCoreSceneProps {
  engineState: EngineCoreState;
  hovered: boolean;
  spinImpulse: number;
  paused: boolean;
}

const NeuralCoreMesh: React.FC<NeuralCoreSceneProps> = ({
  engineState,
  hovered,
  spinImpulse,
  paused
}) => {
  const coreRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const lastImpulseRef = useRef(0);
  const boostVelocityRef = useRef(0);

  const theme = STATE_THEME[engineState];

  useEffect(() => {
    if (spinImpulse !== lastImpulseRef.current) {
      lastImpulseRef.current = spinImpulse;
      boostVelocityRef.current = 4.5;
    }
  }, [spinImpulse]);

  useFrame((clockState, delta) => {
    if (paused) return;

    const clampedDelta = Math.min(delta, 0.05);
    const t = clockState.clock.getElapsedTime();
    const hoverBoost = hovered ? 1.6 : 1;

    if (boostVelocityRef.current > 0) {
      boostVelocityRef.current = Math.max(0, boostVelocityRef.current - clampedDelta * 5.2);
    }

    const rate = theme.speed * hoverBoost + boostVelocityRef.current;

    if (coreRef.current) {
      coreRef.current.rotation.y += clampedDelta * rate;
      coreRef.current.rotation.x += clampedDelta * rate * 0.45;
      const breath = 1 + Math.sin(t * (engineState === 'ready' ? 2.1 : 5.2)) * theme.pulseAmp;
      coreRef.current.scale.setScalar(breath);
    }

    if (innerRef.current) {
      innerRef.current.rotation.y -= clampedDelta * rate * 0.8;
      innerRef.current.rotation.z += clampedDelta * rate * 0.35;
      const innerPulse = 0.56 + Math.sin(t * 4.2) * (theme.pulseAmp * 0.8);
      innerRef.current.scale.setScalar(innerPulse);
    }

    if (ring1Ref.current) {
      ring1Ref.current.rotation.z += clampedDelta * rate * 1.1;
      ring1Ref.current.rotation.x = Math.PI / 3 + Math.sin(t * 1.1) * 0.14;
    }

    if (ring2Ref.current) {
      ring2Ref.current.rotation.z -= clampedDelta * rate * 0.9;
      ring2Ref.current.rotation.y = Math.PI / 4 + Math.cos(t * 0.9) * 0.16;
    }
  });

  return (
    <>
      <ambientLight intensity={0.75} />
      <pointLight position={[3, 3, 4]} intensity={2.2} color={theme.ringColor} />
      <pointLight position={[-3, -2, -2]} intensity={1.1} color={theme.emissive} />

      <Float
        enabled={!paused}
        speed={engineState === 'ready' ? 1.6 : 3.2}
        rotationIntensity={0.22}
        floatIntensity={0.28}
      >
        <group>
          <Icosahedron ref={coreRef} args={[0.92, 0]}>
            <meshStandardMaterial
              color={theme.coreColor}
              emissive={theme.emissive}
              emissiveIntensity={engineState === 'ready' ? 0.65 : 1.25}
              wireframe
              roughness={0.2}
              metalness={0.6}
            />
          </Icosahedron>

          {!theme.wireframeOnly && (
            <Icosahedron ref={innerRef} args={[0.8, 0]}>
              <meshStandardMaterial
                color={theme.coreColor}
                emissive={theme.emissive}
                emissiveIntensity={engineState === 'ready' ? 0.85 : 1.5}
                transparent
                opacity={0.42}
                roughness={0.15}
                metalness={0.7}
              />
            </Icosahedron>
          )}

          <Torus ref={ring1Ref} args={[1.3, 0.032, 12, 48]}>
            <meshStandardMaterial
              color={theme.ringColor}
              emissive={theme.ringColor}
              emissiveIntensity={engineState === 'ready' ? 0.55 : 1.15}
              transparent
              opacity={engineState === 'error' ? 0.55 : 0.85}
            />
          </Torus>

          {(engineState === 'running' || engineState === 'cloud') && (
            <Torus ref={ring2Ref} args={[1.52, 0.022, 10, 48]}>
              <meshStandardMaterial
                color={theme.coreColor}
                emissive={theme.emissive}
                emissiveIntensity={1.1}
                transparent
                opacity={0.72}
              />
            </Torus>
          )}
        </group>
      </Float>
    </>
  );
};

const CoreFallbackSvg: React.FC<{ state: EngineCoreState }> = ({ state }) => (
  <svg
    className={`engine-core-fallback engine-core-fallback--${state}`}
    viewBox="0 0 48 48"
    width="38"
    height="38"
    aria-hidden="true"
  >
    <polygon
      points="24,5 40,14.5 40,33.5 24,43 8,33.5 8,14.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <polygon
      points="24,11 34,17 34,31 24,37 14,31 14,17"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.2"
    />
    <ellipse
      cx="24"
      cy="24"
      rx="20"
      ry="8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeDasharray="4 3"
      transform="rotate(-24 24 24)"
    />
  </svg>
);

export const HybridEngineCore3D: React.FC<HybridEngineCore3DProps> = ({ state, label }) => {
  const reducedMotion = useReducedMotion();
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.hidden || document.visibilityState === 'hidden'
      : false
  );
  const [webglReady, setWebglReady] = useState<boolean>(false);
  const [hovered, setHovered] = useState<boolean>(false);
  const [userPaused, setUserPaused] = useState<boolean>(false);

  useEffect(() => {
    setWebglReady(canUseWebGL());

    const onVisibilityChange = () => {
      setIsTabHidden(document.hidden || document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const paused = Boolean(reducedMotion) || isTabHidden || userPaused;
  const fallback = <CoreFallbackSvg state={state} />;
  const stateLabel = `${label}. ${
    userPaused ? 'Core animation paused. Activate to resume.' : 'Core animation active. Activate to pause.'
  }`;

  return (
    <button
      type="button"
      className={`engine-core-shell engine-core-shell--${state}`}
      title={stateLabel}
      aria-label={stateLabel}
      aria-pressed={userPaused}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => setUserPaused((prev) => !prev)}
    >
      {webglReady ? (
        <CoreErrorBoundary fallback={fallback}>
          <Canvas
            frameloop={paused ? 'demand' : 'always'}
            dpr={[1, 2]}
            camera={{ position: [0, 0, 4.1], fov: 38 }}
            gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
            fallback={fallback}
            style={{ width: '100%', height: '100%', pointerEvents: 'none' }}
          >
            <NeuralCoreMesh
              engineState={state}
              hovered={hovered}
              spinImpulse={0}
              paused={paused}
            />
          </Canvas>
        </CoreErrorBoundary>
      ) : (
        fallback
      )}
    </button>
  );
};
