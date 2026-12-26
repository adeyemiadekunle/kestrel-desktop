import { Button, Dialog } from "@kestrel-code/ui/react";
import React, { useState } from "react";

export interface GoBackDialogProps {
  onGoBack: (keepFiles: boolean) => void;
  onClose: () => void;
}

export function GoBackDialog({ onGoBack, onClose }: GoBackDialogProps) {
  const [putsBack, setPutsBack] = useState(true);
  return (
    <Dialog title="Go back to before this message?" onClose={onClose} className="w-[440px]">
      <div className="k-dialog-body flex flex-col gap-4">
        <p className="text-k-muted">
          You can change the message and send it again. The conversation as it is now stays in the
          list as a copy.
        </p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-k-slate"
            checked={putsBack}
            onChange={(e) => setPutsBack(e.target.checked)}
          />
          Take back what Kestrel changed in files since then
        </label>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" data-autofocus onClick={() => onGoBack(!putsBack)}>
            Go back
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
