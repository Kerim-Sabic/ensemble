# Licence status of the brain meshes (checked 2026-12-07)

Status: every mesh that ships has a stated licence. The mesh files can be shipped with the credit line in
`CREDITS.md` and under CC BY-SA 4.0. Two points are left for a person to decide; neither blocks shipping
(see "Open points").

## What ships and why it is clear

1. Cortex (126 parcels), CC BY-SA 3.0 → shipped as CC BY-SA 4.0.
   - Brainder's page says the models "are by Anderson Winkler" and "are licensed under a Creative Commons
     Attribution-ShareAlike 3.0 Unported License", and offers the cortex split by the Destrieux atlas, one region
     per file. Source: https://brainder.org/research/brain-for-blender/ (read 2026-12-07).
   - Z-Anatomy's licence file lists "Brainder" among the models "used as reference/included and adapted", and
     says all of Z-Anatomy's content is CC BY-SA 4.0. Source:
     https://raw.githubusercontent.com/Z-Anatomy/Models-of-human-anatomy/master/License.txt (read 2026-12-07).
   - Our 126 cortex parcels carry Destrieux names (for example `sulcus_interm_prim_jensen`, `lat_fis_post`),
     which is the parcellation Brainder publishes. A unit test checks the count and the recorded licence.
   - CC BY-SA 3.0 lets an adaptation be shared under a later version of the same licence, so CC BY-SA 4.0 is
     allowed for the adapted files.

2. Deep structures, brainstem and cerebellum (38 parts), CC BY 4.0.
   - These now come straight from the BodyParts3D pack, not from Z-Anatomy. BodyParts3D is licensed CC BY 4.0
     by the Database Center for Life Science. Source:
     https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html (licence page read 2026-11-20 by the pack's
     build; not re-read today).
   - Measured on 2026-12-07: Z-Anatomy's own deep structures are the same BodyParts3D meshes moved by one
     constant offset (0.25 mm, 71.8 mm, -88.6 mm). Six structures present in both sources agree on that offset
     to within 1.14 mm. The build script measures it again on every run and stops if the spread passes 1.5 mm.
     That offset is what places the BodyParts3D parts inside the cortex.
   - CC BY 4.0 material may be included in a CC BY-SA 4.0 work with credit.

3. Nothing else ships. The earlier asset took 101 deep, brainstem and cerebellar structures from Z-Anatomy whose
   licence the pack marked "not stated". All of them were removed. Structures with no BodyParts3D counterpart
   in the pack (septal nuclei, habenula, olive, the cerebellar lobules as separate parts, cranial nerve nuclei)
   are no longer drawn; the cerebellum is one mesh.

## Open points

- The BodyParts3D mesh files of 2013 carry a header that says CC BY-SA 2.1 Japan, while the licence page says
  CC BY 4.0. Shipping the brain files under CC BY-SA 4.0, as we do, satisfies either reading.
- Z-Anatomy's licence file names its brain source as "Brainder" and "White matter" from the University of
  Washington, without a separate licence line. We could not find a licence for a "White matter" model. No
  white-matter mesh ships. If stricter proof is wanted for the cortex, rebuild it from Brainder's own Destrieux
  files and compare shapes; that needs the fit Z-Anatomy made into the BodyParts3D frame to be redone.

## Before shipping to users

- Done (2026-12-07): the credit line from `CREDITS.md` is shown in Settings › About › Licences (row "Brain model", button
  "Credit", `src/renderer/src/components/operator/Licences.tsx`), the root README says the mesh files are not under the
  MIT licence, and `CREDITS.md` stays beside the mesh files in the repository.
- Share-alike applies to the mesh files, not to the application code.

Fallback: when the asset is absent, the view draws a procedural brain (no third-party data).
