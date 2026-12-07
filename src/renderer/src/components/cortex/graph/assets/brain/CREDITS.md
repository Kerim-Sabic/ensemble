# Brain mesh: credits and licence

`brain.glb` and `brain-lite.glb` hold 164 brain structures. They are built by `scripts/build-brain-asset.mjs`
(last run 2026-12-07) from two sources, and every structure has a stated licence (listed per structure in
`parcels.json`).

| Part | Structures | Source | Licence |
| --- | --- | --- | --- |
| Cortex: the gyri and sulci of both hemispheres, named after the Destrieux atlas | 126 | "Brain for Blender" by Anderson M. Winkler, https://brainder.org/research/brain-for-blender/, in the adapted form published by Z-Anatomy, https://github.com/Z-Anatomy/Models-of-human-anatomy | CC BY-SA 3.0 Unported (Winkler); Z-Anatomy's adaptation is CC BY-SA 4.0 |
| Deep structures, brainstem and cerebellum (thalamus, caudate, putamen, globus pallidus, amygdala, hippocampus, fornix, corpus callosum, hypothalamus, midbrain, pons, medulla, cerebellum and others) | 38 | BodyParts3D, (c) The Database Center for Life Science, https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html | CC BY 4.0 |

Changes made for Ensemble: the structures were selected and renamed, the BodyParts3D parts were moved into the
cortex's frame (a translation of about 7 cm up and 9 cm back, measured from structures present in both
sources), and the files were re-encoded with meshopt. At load the view welds, subdivides and smooths them.

In Ensemble (2026-12-07) `brain.glb` is stored without the meshopt compression (quantised attributes are kept), because its decoder compiles WebAssembly and the app's Content-Security-Policy allows none. The geometry is the same; the file is 2.4 MB instead of 1.5 MB. Only `brain.glb` ships; `brain-lite.glb` is not part of this repository. `parcels.json` is kept beside it for the licence check in the tests.

## Credit line (for About › Licences)

Brain model: cortex after "Brain for Blender" by Anderson M. Winkler (brainder.org), CC BY-SA 3.0, as adapted by
Z-Anatomy (CC BY-SA 4.0); deep structures, brainstem and cerebellum from BodyParts3D, (c) The Database Center
for Life Science, CC BY 4.0. Adapted for Ensemble. The brain mesh files are shared under CC BY-SA 4.0.

## What the licence covers

The mesh files (`brain.glb`, `brain-lite.glb`, `parcels.json`) are an adaptation and are shared under
CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Anyone who redistributes or changes them must
keep the credit above and share them under the same licence. This applies to the mesh files only. The code
that loads and draws them is separate and is not covered by it.

Read `LICENCE-STATUS.md` for how each claim was checked.
