import { Briefcase, CalendarDays, CheckSquare, FileText, Heart, Layers, Scale, User, type LucideIcon } from 'lucide-react';
import type { RecordKind } from '../../memory/records';

/** Kind is carried by shape and wording, never by colour alone. */
export const KIND_ICON: Record<RecordKind, LucideIcon> = {
  preference: Heart,
  project: Layers,
  person: User,
  task: CheckSquare,
  decision: Scale,
  date: CalendarDays,
  document: FileText,
  context: Briefcase,
};
