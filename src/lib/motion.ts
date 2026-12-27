import type { Variants, Transition } from "motion/react"

/**
 * One motion vocabulary for the whole product.
 *
 * `motion` was installed and used in four files, each inventing its own duration and easing. The
 * result was an app where different lists animated differently, which reads as inconsistent rather
 * than as considered. Everything now draws from these presets.
 *
 * Two rules hold throughout:
 *
 *  - Motion explains, it does not decorate. A staggered entrance says "these arrived together and
 *    there are several". A lift on hover says "this is interactive". Neither is there for effect.
 *  - Everything is opt-out. `useReducedMotion` is checked by the components that consume these
 *    presets, and the CSS utilities carry a matching `prefers-reduced-motion` guard, so a user who
 *    has asked for less motion gets a still interface rather than a slower one.
 */

/** A short, decisive transition. Anything longer reads as lag on a click. */
export const EASE_OUT: Transition = { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
export const EASE_SNAP: Transition = { duration: 0.16, ease: [0.4, 0, 0.2, 1] }

/** A panel arriving: small, fast, no scale. Scaling text makes it shimmer as it settles. */
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: EASE_OUT },
}

/**
 * A list entrance.
 *
 * Children stagger by a small amount so a long register reads as one arrival rather than as
 * several hundred simultaneous ones. The stagger is capped: past a certain point the last rows
 * finish animating long after the user has started reading the first.
 */
export const listStagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.035, delayChildren: 0.02 } },
}

export const listItem: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: EASE_OUT },
}

/** A dialog or sheet: scales up slightly, because it arrives from the user's action. */
export const popIn: Variants = {
  hidden: { opacity: 0, scale: 0.97, y: 4 },
  visible: { opacity: 1, scale: 1, y: 0, transition: EASE_SNAP },
}

/** Interactive surfaces that should acknowledge a pointer. */
export const lift = { whileHover: { y: -2 }, whileTap: { scale: 0.99 } }

/**
 * The stagger ceiling, in items.
 *
 * Beyond this the remaining rows appear without stagger. A register of four hundred people should
 * not spend fourteen seconds finishing its entrance.
 */
export const STAGGER_CAP = 24

/** Whether to stagger a given list, given its length. */
export const shouldStagger = (count: number): boolean => count > 1 && count <= STAGGER_CAP