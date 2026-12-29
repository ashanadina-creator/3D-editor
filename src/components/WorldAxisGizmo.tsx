import React, { forwardRef, useImperativeHandle, useRef } from 'react';

export interface WorldAxisGizmoHandle {
  setCameraQuaternion: (qx: number, qy: number, qz: number, qw: number) => void;
}

interface WorldAxisGizmoProps {
  size?: number;
  className?: string;
}

interface AxisDef {
  id: 'px' | 'py' | 'pz' | 'nx' | 'ny' | 'nz';
  dir: [number, number, number];
  color: string;
  positive: boolean;
  label?: 'X' | 'Y' | 'Z';
}

const AXES: AxisDef[] = [
  { id: 'px', dir: [1, 0, 0], color: '#ef4444', positive: true, label: 'X' },
  { id: 'py', dir: [0, 1, 0], color: '#22c55e', positive: true, label: 'Y' },
  { id: 'pz', dir: [0, 0, 1], color: '#3b82f6', positive: true, label: 'Z' },
  { id: 'nx', dir: [-1, 0, 0], color: '#ef4444', positive: false },
  { id: 'ny', dir: [0, -1, 0], color: '#22c55e', positive: false },
  { id: 'nz', dir: [0, 0, -1], color: '#3b82f6', positive: false },
];

// Default initial camera orientation matching PerspectiveCamera at (3.6, 2.7, 4.1) looking at origin
const DEFAULT_ARM = 9.0;

function rotateVecByInvQuat(
  vx: number,
  vy: number,
  vz: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number
): [number, number, number] {
  // Inverse unit quaternion = (-qx, -qy, -qz, qw)
  const ix = -qx;
  const iy = -qy;
  const iz = -qz;
  const iw = qw;
  // q * v
  const tx = iw * vx + iy * vz - iz * vy;
  const ty = iw * vy + iz * vx - ix * vz;
  const tz = iw * vz + ix * vy - iy * vx;
  const tw = -ix * vx - iy * vy - iz * vz;
  // (q * v) * q^-1
  return [
    tx * iw + tw * -ix + ty * -iz - tz * -iy,
    ty * iw + tw * -iy + tz * -ix - tx * -iz,
    tz * iw + tw * -iz + tx * -iy - ty * -ix,
  ];
}

/**
 * Dynamic Blender-style 3-axis World Orientation Gizmo.
 * Updates SVG DOM nodes imperatively from the viewport camera quaternion for 60fps
 * zero-re-render tracking while orbiting, panning, or switching camera presets.
 */
export const WorldAxisGizmo = forwardRef<WorldAxisGizmoHandle, WorldAxisGizmoProps>(
  function WorldAxisGizmo({ size = 24, className }, ref) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const groupRefs = useRef<Record<string, SVGGElement | null>>({});
    const lineRefs = useRef<Record<string, SVGLineElement | null>>({});
    const dotRefs = useRef<Record<string, SVGCircleElement | null>>({});
    const labelRefs = useRef<Record<string, SVGTextElement | null>>({});

    useImperativeHandle(
      ref,
      () => ({
        setCameraQuaternion(qx: number, qy: number, qz: number, qw: number) {
          const svg = svgRef.current;
          if (!svg) return;

          const transformed = AXES.map((axis) => {
            const [rx, ry, rz] = rotateVecByInvQuat(
              axis.dir[0],
              axis.dir[1],
              axis.dir[2],
              qx,
              qy,
              qz,
              qw
            );
            return { axis, rx, ry, rz };
          });

          // Sort back-to-front by camera-space Z depth (rz > 0 faces viewer)
          transformed.sort((a, b) => a.rz - b.rz);

          for (const { axis, rx, ry, rz } of transformed) {
            const g = groupRefs.current[axis.id];
            const line = lineRefs.current[axis.id];
            const dot = dotRefs.current[axis.id];
            const text = labelRefs.current[axis.id];

            const endX = rx * DEFAULT_ARM;
            const endY = -ry * DEFAULT_ARM;
            const depth01 = (rz + 1) * 0.5; // 0 (back) .. 1 (front)

            if (line) {
              line.setAttribute('x2', endX.toFixed(2));
              line.setAttribute('y2', endY.toFixed(2));
              line.setAttribute('opacity', (0.35 + depth01 * 0.65).toFixed(2));
            }
            if (dot) {
              dot.setAttribute('cx', endX.toFixed(2));
              dot.setAttribute('cy', endY.toFixed(2));
              if (axis.positive) {
                dot.setAttribute('r', (2.6 + depth01 * 1.15).toFixed(2));
                dot.setAttribute('opacity', (0.55 + depth01 * 0.45).toFixed(2));
              } else {
                dot.setAttribute('r', (1.45 + depth01 * 0.7).toFixed(2));
                dot.setAttribute('opacity', (0.25 + depth01 * 0.5).toFixed(2));
              }
            }
            if (text) {
              text.setAttribute('x', endX.toFixed(2));
              text.setAttribute('y', (endY + 0.15).toFixed(2));
              text.setAttribute('opacity', rz > -0.25 ? (0.65 + depth01 * 0.35).toFixed(2) : '0.35');
            }
            if (g) {
              svg.appendChild(g);
            }
          }
        },
      }),
      []
    );

    return (
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="-14 -14 28 28"
        width={size}
        height={size}
        aria-hidden="true"
        className={className}
      >
        <circle cx="0" cy="0" r="1.4" fill="#cbd5e1" opacity="0.65" />
        {AXES.map((axis) => (
          <g
            key={axis.id}
            ref={(el) => {
              groupRefs.current[axis.id] = el;
            }}
          >
            {axis.positive && (
              <line
                ref={(el) => {
                  lineRefs.current[axis.id] = el;
                }}
                x1="0"
                y1="0"
                x2={(axis.dir[0] * DEFAULT_ARM).toFixed(2)}
                y2={(-axis.dir[1] * DEFAULT_ARM).toFixed(2)}
                stroke={axis.color}
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            )}
            <circle
              ref={(el) => {
                dotRefs.current[axis.id] = el;
              }}
              cx={(axis.dir[0] * DEFAULT_ARM).toFixed(2)}
              cy={(-axis.dir[1] * DEFAULT_ARM).toFixed(2)}
              r={axis.positive ? '3.3' : '1.7'}
              fill={axis.positive ? axis.color : '#161920'}
              stroke={axis.color}
              strokeWidth={axis.positive ? '0' : '1.15'}
            />
            {axis.positive && axis.label && (
              <text
                ref={(el) => {
                  labelRefs.current[axis.id] = el;
                }}
                x={(axis.dir[0] * DEFAULT_ARM).toFixed(2)}
                y={(-axis.dir[1] * DEFAULT_ARM + 0.15).toFixed(2)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="4.6"
                fontWeight="800"
                fontFamily="ui-sans-serif, system-ui, sans-serif"
                fill="#0b0f17"
              >
                {axis.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    );
  }
);
