import React, { useState } from "react";
import { Button } from "./Button.js";

export interface QuestionCardProps {
  text: string;
  options: string[];
  /** The MCP server that asks. Without it, it is Kestrel. */
  server?: string;
  /** A page that the question is about, such as one to sign in on. */
  url?: string;
  /** Opens that page. It happens with the first option. */
  onOpenPage?: (url: string) => void;
  onAnswer: (answer: string | null) => void;
  disabled?: boolean;
}

export function QuestionCard({
  text,
  options,
  server,
  url,
  onOpenPage,
  onAnswer,
  disabled,
}: QuestionCardProps) {
  const [own, setOwn] = useState("");
  const choose = (option: string, index: number) => {
    if (url && index === 0) onOpenPage?.(url);
    onAnswer(option);
  };
  return (
    <section className="k-ask" aria-label="A question for you">
      <h3 className="k-ask-title">
        <span className="k-dot" />
        {server ? `The MCP server ${server} asks` : "Kestrel asks"}
      </h3>
      <p className="k-ask-text">{text}</p>
      {url && <pre className="k-ask-what">{url}</pre>}
      {options.length > 0 && (
        <div className="k-ask-options">
          {options.map((option, index) => (
            <Button key={option} disabled={disabled} onClick={() => choose(option, index)}>
              {option}
            </Button>
          ))}
        </div>
      )}
      {!url && (
        <form
          className="k-ask-actions"
          onSubmit={(e) => {
            e.preventDefault();
            if (own.trim()) onAnswer(own.trim());
          }}
        >
          <input
            className="k-field"
            style={{ flex: "1 1 200px", width: "auto" }}
            aria-label="Your own answer"
            placeholder={options.length > 0 ? "Something else" : "Your answer"}
            value={own}
            disabled={disabled}
            onChange={(e) => setOwn(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={disabled || !own.trim()}>
            Answer
          </Button>
          <Button variant="ghost" disabled={disabled} onClick={() => onAnswer(null)}>
            Skip
          </Button>
        </form>
      )}
    </section>
  );
}
