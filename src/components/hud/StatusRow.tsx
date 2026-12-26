import React from 'react';
import StatusLamp, { type Tone } from './StatusLamp';

interface StatusRowProps {
  label: string;
  value: string;
  tone: Tone;
}

const StatusRow: React.FC<StatusRowProps> = ({ label, value, tone }) => (
  <div className="flex items-center gap-3">
    <StatusLamp tone={tone} size={6} />
    <dt className="label flex-1">{label}</dt>
    <dd className="readout">{value}</dd>
  </div>
);

export default StatusRow;
