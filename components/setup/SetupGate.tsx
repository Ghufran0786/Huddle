"use client";

/** Requires a resume + job description at the start of every app session
 *  before the workspace opens. The "New interview" button in the title bar
 *  dispatches NEW_INTERVIEW_EVENT to re-open the screen mid-session. */

import { useEffect, useState, type ReactNode } from "react";
import { NewInterview } from "@/components/setup/NewInterview";
import { useTab } from "@/components/TabContext";

export const NEW_INTERVIEW_EVENT = "huddle:new-interview";

export function SetupGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [reopened, setReopened] = useState(false);
  const { setCompactMode } = useTab();

  useEffect(() => {
    const open = () => {
      setCompactMode(false);
      setReopened(true);
    };
    window.addEventListener(NEW_INTERVIEW_EVENT, open);
    return () => window.removeEventListener(NEW_INTERVIEW_EVENT, open);
  }, [setCompactMode]);

  if (!ready) {
    return <NewInterview onDone={() => setReady(true)} />;
  }

  return (
    <>
      {children}
      {reopened && (
        <NewInterview
          onDone={() => setReopened(false)}
          onCancel={() => setReopened(false)}
        />
      )}
    </>
  );
}
