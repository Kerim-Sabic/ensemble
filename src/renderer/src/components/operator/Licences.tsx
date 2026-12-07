// About › Licences. The Operator is built on open-source work under the Apache License 2.0, which
// asks that its licence and NOTICE reach everyone who gets it. This screen is the one place in
// Ensemble that names that work (scripts/checks/operator-shell.ts holds every other screen to that).
import { useState, type ComponentType, type ReactNode } from 'react'
import type { OperatorLicences } from '@shared/operator-ui'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button } from '../ui'

type SectionProps = { title: string; children: ReactNode }
type RowProps = { label: string; hint?: string; children: ReactNode }

// The credit the brain mesh's licences ask for (CC BY-SA 3.0 and 4.0, CC BY 4.0). Same words as
// components/cortex/graph/assets/brain/CREDITS.md, which ships beside the mesh files.
const BRAIN_CREDIT =
  'Cortex after "Brain for Blender" by Anderson M. Winkler (brainder.org), CC BY-SA 3.0, as adapted by Z-Anatomy (CC BY-SA 4.0); deep structures, brainstem and cerebellum from BodyParts3D, © The Database Center for Life Science, CC BY 4.0. Adapted for Ensemble. The brain mesh files are shared under CC BY-SA 4.0.'

type Shown = 'ensemble' | 'license' | 'notice' | 'brain' | null

export function AboutLicences({ Section, Row }: { Section: ComponentType<SectionProps>; Row: ComponentType<RowProps> }) {
  const [text, setText] = useState<OperatorLicences | null>(null)
  const [shown, setShown] = useState<Shown>(null)
  const version = useStore((s) => s.env.version)
  const show = async (which: Exclude<Shown, null>): Promise<void> => {
    if (shown === which) return setShown(null)
    if (!text && which !== 'brain') setText(await api.operatorLicences())
    setShown(which)
  }
  const body = shown === 'brain' ? BRAIN_CREDIT : !text || !shown ? '' : shown === 'ensemble' ? text.ensemble.license : shown === 'license' ? text.operator.license : text.operator.notice
  const toggle = (which: Exclude<Shown, null>, label: string) => (
    <Button size="sm" variant={shown === which ? 'primary' : 'secondary'} onClick={() => void show(which)}>
      {label}
    </Button>
  )
  return (
    <Section title="About">
      <Row label="Ensemble" hint={`Version ${version || 'unknown'}. Released under the MIT License.`}>
        {toggle('ensemble', 'Licence')}
      </Row>
      <Row label="Licences" hint="The Operator is built on Nod by n8n GmbH, used and changed under the Apache License 2.0. Files that were changed say so. Its licence and NOTICE come with Ensemble, as that licence asks.">
        {toggle('license', 'Apache-2.0')}
        {toggle('notice', 'NOTICE')}
      </Row>
      <Row label="Brain model" hint="The brain in Cortex's Graph tab is built from anatomy models shared under Creative Commons licences (CC BY-SA 4.0 for the mesh files). Their credit comes with Ensemble, as those licences ask.">
        {toggle('brain', 'Credit')}
      </Row>
      {shown && (
        <div className="found pb-3">
          <pre className={cn('selectable max-h-72 overflow-auto rounded-[10px] bg-surface-2 px-3.5 py-3 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]')}>{body}</pre>
        </div>
      )}
    </Section>
  )
}
