// ============================================================================
// ComponentShowcase — the design-system proof page (Phase 1.3).
// apps/web/src/modules/production-scheduling/screens/ComponentShowcase.tsx
//
// Renders every base component with representative data so the whole visual
// language can be reviewed in one screen before any real screen is built.
// Route: /production-scheduling/_showcase (dev-only, see routes.tsx).
// ============================================================================
import React, { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Boxes,
  ClipboardList,
  Gauge,
  Home,
  ListChecks,
  PackageX,
  Wrench,
} from 'lucide-react';
import {
  StatusBadge,
  ProvenanceTag,
  ProgressRing,
  ProgressBar,
  QtyStepper,
  PulseTile,
  ReadinessMeter,
  MachineCard,
  IssueCard,
  ConflictCard,
  GroupAccordion,
  TopBar,
  BottomNav,
  Fab,
  OfflineBanner,
  PendingSyncChip,
  UndoToast,
} from '../components/ui';
import {
  MACHINE_DAY_STATUS_TOKENS,
  ISSUE_SEVERITY_TOKENS,
  ISSUE_STATUS_TOKENS,
  SCHEDULE_ENTRY_STATUS_TOKENS,
  ORDER_PRIORITY_TOKENS,
  TYPE,
  type MachineDayStatus,
  type IssueSeverity,
  type IssueStatus,
  type ScheduleEntryStatus,
  type OrderPriority,
} from '../model/tokens';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-3">
    <h2 className={TYPE.h2}>{title}</h2>
    <div className="flex flex-wrap items-start gap-3">{children}</div>
  </section>
);

export const ComponentShowcase: React.FC = () => {
  const [qty, setQty] = useState(120);
  const [nav, setNav] = useState('home');
  const [toast, setToast] = useState(true);

  return (
    <div className="min-h-screen bg-[#F6F4EF] pb-24">
      <TopBar
        title="Design System"
        subtitle="Production Scheduling Control Tower"
        actions={<PendingSyncChip label="2 queued" />}
      />
      <OfflineBanner pendingCount={2} />

      <div className="mx-auto flex max-w-5xl flex-col gap-8 p-4">
        <Section title="Status badges — machine day">
          {(Object.keys(MACHINE_DAY_STATUS_TOKENS) as MachineDayStatus[]).map((k) => (
            <StatusBadge key={k} token={MACHINE_DAY_STATUS_TOKENS[k]} />
          ))}
        </Section>

        <Section title="Status badges — issue severity">
          {(Object.keys(ISSUE_SEVERITY_TOKENS) as IssueSeverity[]).map((k) => (
            <StatusBadge key={k} token={ISSUE_SEVERITY_TOKENS[k]} />
          ))}
        </Section>

        <Section title="Status badges — issue lifecycle">
          {(Object.keys(ISSUE_STATUS_TOKENS) as IssueStatus[]).map((k) => (
            <StatusBadge key={k} token={ISSUE_STATUS_TOKENS[k]} />
          ))}
        </Section>

        <Section title="Status badges — schedule entry">
          {(Object.keys(SCHEDULE_ENTRY_STATUS_TOKENS) as ScheduleEntryStatus[]).map((k) => (
            <StatusBadge key={k} token={SCHEDULE_ENTRY_STATUS_TOKENS[k]} />
          ))}
        </Section>

        <Section title="Status badges — order priority">
          {(Object.keys(ORDER_PRIORITY_TOKENS) as OrderPriority[]).map((k) => (
            <StatusBadge key={k} token={ORDER_PRIORITY_TOKENS[k]} />
          ))}
        </Section>

        <Section title="Provenance tags">
          <ProvenanceTag source="manual" detail="Ravi" />
          <ProvenanceTag source="auto_carry" />
          <ProvenanceTag source="auto_cutoff" />
          <ProvenanceTag source="qty_heartbeat" />
          <ProvenanceTag source="system" />
        </Section>

        <Section title="Progress">
          <ProgressRing produced={320} planned={400} />
          <ProgressRing produced={80} planned={400} color="#C4433A" />
          <div className="w-48">
            <ProgressBar produced={320} planned={400} />
          </div>
        </Section>

        <Section title="Pulse tiles">
          <div className="grid w-full grid-cols-2 gap-3 md:grid-cols-4">
            <PulseTile label="Running" value={182} icon={Gauge} />
            <PulseTile label="Down" value={6} icon={AlertOctagon} accent="#C4433A" accentBg="#FBE1DE" alert />
            <PulseTile label="Assumed" value={12} icon={Activity} accent="#B9790A" accentBg="#FBF0D6" />
            <PulseTile label="Open Issues" value={9} icon={ClipboardList} accent="#E8622C" accentBg="#FBE4D8" />
          </div>
        </Section>

        <Section title="Readiness meter">
          <div className="w-full max-w-sm">
            <ReadinessMeter
              segments={[
                { key: 'material', label: 'Material', level: 'at_risk', detail: 'RM-12 short 40kg' },
                { key: 'machine', label: 'Machine', level: 'ready' },
                { key: 'manpower', label: 'Manpower', level: 'ready' },
              ]}
            />
          </div>
        </Section>

        <Section title="Qty stepper">
          <QtyStepper value={qty} onChange={setQty} presets={[10, 50, 100]} />
        </Section>

        <Section title="Machine cards">
          <div className="flex w-full max-w-md flex-col gap-2">
            <MachineCard
              code="M-047"
              name="CNC Turning Center 47"
              status="confirmed"
              orderCode="SO-1023"
              productName="Bearing Housing"
              produced={320}
              planned={400}
              provenance="qty_heartbeat"
            />
            <MachineCard
              code="M-112"
              name="Injection Moulding 112"
              status="down"
              orderCode="SO-1088"
              productName="Cap Assembly"
              produced={40}
              planned={600}
              provenance="manual"
              hasIssue
            />
          </div>
        </Section>

        <Section title="Issue cards">
          <div className="flex w-full max-w-md flex-col gap-2">
            <IssueCard
              title="Hydraulic pressure loss on main ram"
              severity="stops_production"
              status="reported"
              location="M-112"
              reportedBy="Ravi K."
              sla="Ack overdue 4m"
              slaBreached
              impacts={[
                { label: 'Blocks SO-1088', detail: '560 pcs' },
                { label: 'Delays SO-1090', detail: '2h' },
              ]}
            />
            <IssueCard
              title="RM-12 below minimum stock"
              severity="at_risk"
              status="acknowledged"
              location="RM Store"
              reportedBy="Store"
              sla="Ack in 12m"
              impacts={[{ label: 'At risk SO-1023', detail: '400 pcs' }]}
            />
          </div>
        </Section>

        <Section title="Conflict card">
          <div className="w-full max-w-md">
            <ConflictCard
              title="M-047 double-booked for shift B"
              sides={[
                { label: 'SO-1023', detail: '400 pcs · due today' },
                { label: 'SO-1031', detail: '250 pcs · due tomorrow' },
              ]}
              suggestion="Move SO-1031 to M-052 (idle, same capability)"
              actions={[
                { label: 'Reassign', onClick: () => {} },
                { label: 'Split', onClick: () => {}, variant: 'ghost' },
              ]}
            />
          </div>
        </Section>

        <Section title="Group accordion">
          <div className="flex w-full max-w-md flex-col gap-2">
            <GroupAccordion title="CNC" count={48} exceptions={3} defaultOpen>
              <MachineCard code="M-047" name="CNC Turning Center 47" status="confirmed" produced={320} planned={400} />
              <MachineCard code="M-048" name="CNC Turning Center 48" status="down" produced={0} planned={400} hasIssue />
            </GroupAccordion>
            <GroupAccordion title="Press" count={36} exceptions={0} />
          </div>
        </Section>

        <Section title="Icons used by the shell">
          <Home size={20} />
          <ListChecks size={20} />
          <Boxes size={20} />
          <Wrench size={20} />
          <PackageX size={20} />
        </Section>
      </div>

      <Fab label="Report Issue" onClick={() => {}} />
      <BottomNav
        items={[
          { key: 'home', label: 'Pulse', icon: Home },
          { key: 'machines', label: 'Machines', icon: Gauge },
          { key: 'issues', label: 'Issues', icon: ClipboardList, badge: 9 },
          { key: 'plan', label: 'Plan', icon: ListChecks },
        ]}
        activeKey={nav}
        onSelect={setNav}
      />
      {toast ? (
        <UndoToast message="M-047 confirmed" onUndo={() => {}} onDismiss={() => setToast(false)} />
      ) : null}
    </div>
  );
};

export default ComponentShowcase;
