# Trial copy of the NDESC website

This repository is a copy of the live site (nasifnaser06-cyber/ndesc-website, ndesc.com).
Design tests and trial changes are made here first. The live site only changes when the
club asks for a change to be copied across.

Differences from the live site, kept on purpose:

1. The NESS registration form is open for testing at trial prices (`content/site.ts`, `registration`). Its
   `endpoint` may only ever be the TRIAL sheet's address, never the real one. Set-up: `registration/trial/GUIDE.md`.
2. Every page tells search engines not to index it (`app/(site)/layout.tsx`), so this copy
   never competes with ndesc.com in search results.

3. `registration/android-app` builds "NESSX Trial" (orange icon, its own app ID), not the real app.
4. `registration/trial/` holds the one-file trial scripts, made by `build.py` from the normal ones.

When a change is copied to the live site, leave these out.
