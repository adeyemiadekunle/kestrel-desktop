import React from "react";
import { Badge } from "./Badge.js";
import { ChoicePromptCard, type ChoicePromptOption } from "./ChoicePromptCard.js";

export type ApprovalChoice = "allow_once" | "always_session" | "always_save" | "deny";

export interface ApprovalCardProps {
  /** What Kestrel wants to do, such as "run command `npm test`". */
  actionSummary: string;
  onDecide: (choice: ApprovalChoice, note?: string) => void;
  /** What stays allowed for the rest of the session, such as "this exact command". */
  alwaysLabel?: string;
  /** What can stay allowed for good. Without this, it is not offered. */
  saveLabel?: string | null;
  /** Optional risk level badge ("high" | "medium" | "low"). */
  risk?: string | null;
  /** Whether the requested action uses network access. */
  usesNetwork?: boolean;
  /** Target file path when approving a file modification. */
  targetPath?: string | null;
  disabled?: boolean;
}

export function ApprovalCard({
  actionSummary,
  onDecide,
  alwaysLabel = "this",
  saveLabel,
  risk,
  usesNetwork,
  targetPath,
  disabled,
}: ApprovalCardProps) {
  const riskTone = risk === "high" ? "bad" : risk === "medium" ? "warn" : "neutral";
  const hasMeta = Boolean(risk || usesNetwork || targetPath);

  const options: ChoicePromptOption[] = [
    { id: "allow_once", label: "Yes, allow this time" },
    {
      id: "always_session",
      label: (
        <>
          Yes, and always allow <strong>{alwaysLabel}</strong> in this session
        </>
      ),
    },
  ];
  if (saveLabel) {
    options.push({
      id: "always_save",
      label: (
        <>
          Yes, and always allow <strong>{saveLabel}</strong>
        </>
      ),
    });
  }

  return (
    <ChoicePromptCard
      ariaLabel="Kestrel asks for your approval"
      title="May Kestrel do this?"
      meta={
        hasMeta ? (
          <>
            {risk && (
              <Badge tone={riskTone}>
                {risk === "high" ? "High risk" : risk === "medium" ? "Medium risk" : "Low risk"}
              </Badge>
            )}
            {usesNetwork && <Badge tone="signal">Network</Badge>}
            {targetPath && <Badge tone="slate">{targetPath}</Badge>}
          </>
        ) : undefined
      }
      detail={actionSummary}
      options={options}
      customRow={{
        prefix: "No",
        placeholder: "(tell Kestrel what to do instead)",
        ariaLabel: "Say no and tell Kestrel what to do instead",
        allowEmpty: true,
      }}
      onSelectOption={(id) => onDecide(id as ApprovalChoice)}
      onSubmitCustom={(note) => onDecide("deny", note || undefined)}
      onSkip={() => onDecide("deny")}
      disabled={disabled}
    />
  );
}
