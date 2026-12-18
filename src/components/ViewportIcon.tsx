import * as React from "react";

export type ViewportPosition =
  | "viewport" | "top" | "bottom" | "front" | "back" | "left" | "right";

export interface ViewportIconProps extends React.SVGProps<SVGSVGElement> {
  pos: ViewportPosition;
  size?: number | string;
  stroke?: string;
  axisColor?: string;
  hatchColor?: string;
}

/**
 * Transparent-cube viewport orientation icon.
 *
 * Usage: <ViewportIcon pos="top" />
 * No icon library or external SVG asset is required.
 */
export function ViewportIcon({
  pos,
  size = 32,
  stroke = "currentColor",
  axisColor = "#159b59",
  hatchColor = "#E87500",
  ...svgProps
}: ViewportIconProps) {
  const patternId = React.useId().replace(/:/g, "");
  const hatch = `url(#viewport-hatch-${patternId})`;

  // Each key maps to one distinct cube face in the shared axonometric view.
  // Left and back are separate faces; back is the opposite of front.
  const faces: Record<ViewportPosition, string | null> = {
    viewport: null,
    top: "0,-44 -38,-22 0,0 38,-22",
    bottom: "0,44 -38,22 0,0 38,22",
    front: "-38,-22 0,0 0,44 -38,22",
    left: "-38,-22 0,-44 0,0 -38,22",
    right: "38,-22 0,0 0,44 38,22",
    back: "0,-44 38,-22 38,22 0,0",
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-54 -62 108 124"
      width={size}
      height={size}
      fill="none"
      role="img"
      aria-label={`${pos} view`}
      {...svgProps}
    >
      <defs>
        <pattern
          id={`viewport-hatch-${patternId}`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-38)"
        >
          <path
            d="M0 0V6"
            stroke={hatchColor}
            strokeWidth="3"
            strokeLinecap="square"
          />
        </pattern>
      </defs>

      {/* Flip vertically for bottom so its underside is highlighted. */}
      <g transform={pos === "bottom" ? "scale(1 -1)" : undefined}>
        {faces[pos] && (
          <polygon
            points={faces[pos]!}
            fill={hatch}
            stroke={hatchColor}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        )}

        {/* Shared transparent cube geometry */}
        <path
          d="M0 -44 L-38 -22 L0 0 L38 -22 Z
             M-38 -22 L-38 22 L0 44 L38 22 L38 -22
             M0 0 L0 44"
          stroke={stroke}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Hidden/rear construction edges */}
        <path
          d="M0 -44 L0 0 M-38 22 L0 0 M0 0 L38 22"
          stroke={stroke}
          strokeWidth="2"
          strokeDasharray="3.5 3.5"
          opacity="0.75"
        />

        {/* Green orientation axes */}
        <path
          d="M0 -51 L0 -8 M0 0 L20 -12"
          stroke={axisColor}
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export default ViewportIcon;
