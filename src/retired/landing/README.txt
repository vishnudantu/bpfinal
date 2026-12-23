Retired landing page (NOT served, NOT part of any route)
--------------------------------------------------------
Next.js serves routes only from src/app/. This directory is outside it.

Why this exists
  The public marketing page was consolidated at "/" (src/app/page.tsx) and
  src/app/landing/page.tsx became a permanent redirect to "/". The older page
  that used to be served at /landing is kept here so no one's work is lost.

What is here
  layout.tsx, providers.tsx, globals.css   moved unchanged from src/app/landing/
  page.compiled.js                         the old page as compiled by the last
                                           build. The original page.tsx source was
                                           overwritten before it was moved and could
                                           not be recovered; its full text content
                                           (headlines, features, statistics,
                                           testimonials) is also in
                                           src/content/landing.json, unchanged.

Before reusing any of its copy
  It contains claims that must not be published as they stand: testimonials
  attributed to named organisations and people, ticket and venue statistics, an
  uptime figure, certifications, and free-trial and pricing offers.
