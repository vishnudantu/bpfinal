import * as React from "react"

/**
 * The Behindplay mark.
 *
 * The artwork is rendered from files rather than inlined: each SVG declares element ids
 * (`title`, `stadium`, letter ids), which would be duplicated if two copies were inlined in
 * one page. Width and height are always set from the artwork's own aspect ratio, so the box is
 * reserved before the file loads and nothing shifts.
 *
 *   mark="logo"       the stadium mark with the wordmark (934 x 154)
 *   mark="monogram"   the stadium mark alone (184 x 184)
 *
 * `on` chooses the file for the surface behind it:
 *   on="light"        ink wordmark, for light backgrounds          (default)
 *   on="dark"         white wordmark and pitch, for dark backgrounds
 */

export type BrandMark = "logo" | "monogram"
export type BrandSurface = "light" | "dark"

/** Intrinsic sizes of the artwork, in pixels. */
const SIZE = {
  logo: { width: 934, height: 154 },
  monogram: { width: 184, height: 184 },
} as const

const FILE = {
  logo: { light: "/brand/bp-logo.svg", dark: "/brand/bp-logo-white.svg" },
  monogram: { light: "/brand/bp-monogram.svg", dark: "/brand/bp-monogram.svg" },
} as const

/** The monogram's wordless artwork is not available inverted, so on dark surfaces it sits on a light tile. */
const MONOGRAM_TILE = "bg-white"

export interface BrandLogoProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  mark?: BrandMark
  on?: BrandSurface
  /** Rendered height in pixels. Width follows from the artwork's aspect ratio. */
  height?: number
  /**
   * The accessible name. Required unless `decorative` is set: a logo is the link's name when it
   * is the only thing inside one, and an image with no name is skipped by screen readers.
   */
  label?: string
  /** True when the logo sits beside visible text that already names the product. */
  decorative?: boolean
}

export function BrandLogo({
  mark = "logo",
  on = "light",
  height = 28,
  label,
  decorative = false,
  className,
  style,
  ...rest
}: BrandLogoProps) {
  const { width: intrinsicWidth, height: intrinsicHeight } = SIZE[mark]
  const width = Math.round((height * intrinsicWidth) / intrinsicHeight)

  if (mark === "monogram" && on === "dark") {
    // The tile makes the ink pitch readable on a dark surface; the image itself is what is named.
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${MONOGRAM_TILE} ${className ?? ""}`}
        style={{ width: height, height, ...style }}
      >
        {/* A same-origin vector with explicit dimensions: next/image would add a resizing
            request and a config exception for a file that is already 1–3 KB. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={FILE.monogram.light}
          alt={decorative ? "" : (label ?? "Behindplay")}
          width={intrinsicWidth}
          height={intrinsicHeight}
          decoding="async"
          {...rest}
          style={{ width: "100%", height: "100%", objectFit: "contain", padding: "12%" }}
        />
      </span>
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- see the note above
    <img
      src={FILE[mark][on]}
      alt={decorative ? "" : (label ?? "Behindplay")}
      width={intrinsicWidth}
      height={intrinsicHeight}
      decoding="async"
      {...rest}
      className={`inline-block shrink-0 ${className ?? ""}`}
      style={{ width, height, maxWidth: "100%", ...style }}
    />
  )
}
