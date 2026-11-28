import { forwardRef } from "react";
import type { LucideProps } from "lucide-react";

export const FullStandardApplicationIcon = forwardRef<SVGSVGElement, LucideProps>(
  function FullStandardApplicationIcon(
    {
      color = "currentColor",
      size = 24,
      strokeWidth = 2,
      absoluteStrokeWidth,
      ...props
    },
    ref,
  ) {
    const numericSize = Number(size);
    const resolvedStrokeWidth =
      absoluteStrokeWidth && Number.isFinite(numericSize)
        ? (Number(strokeWidth) * 24) / numericSize
        : strokeWidth;

    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={resolvedStrokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        <path d="M6 7H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h9" />
        <path d="M9 4H8a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9" />
        <path d="M12 2h5l4 4v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
        <path d="M17 2v5h4" />
        <path d="M13.5 11h4" />
        <path d="M13.5 15h3" />
      </svg>
    );
  },
);
