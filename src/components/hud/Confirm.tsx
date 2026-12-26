import React from 'react';

/** An inline question before something that cannot be undone. The safe answer has focus. */
const Confirm: React.FC<{ question: string; action: string; onConfirm: () => void; onCancel: () => void }> = ({
  question,
  action,
  onConfirm,
  onCancel,
}) => (
  <div role="alertdialog" aria-label={question} className="panel-inset space-y-3 p-4">
    <p className="text-sm leading-relaxed text-ink">{question}</p>
    <div className="flex gap-2">
      <button autoFocus onClick={onCancel} className="text-button">
        Keep it
      </button>
      <button onClick={onConfirm} className="text-button !border-signal-alert/50 !text-signal-alert">
        {action}
      </button>
    </div>
  </div>
);

export default Confirm;
