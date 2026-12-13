"use client";

/** New Interview screen, shown on every app start before the workspace and
 *  whenever the user clicks "New interview". The resume (pre-filled from the
 *  last session, replaceable) and a fresh job description are required.
 *  Both are saved to the backend and sent with every answer request, so the
 *  whole session is tailored to this candidate and this role. */

import { FileText, Loader2, Sparkles, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useInterviewContext } from "@/components/InterviewContextProvider";
import { useTranscription } from "@/components/TranscriptionContext";
import { parseResumeFile } from "@/lib/resume-parser";

const MAX_FIELD_CHARS = 20_000;

export interface NewInterviewProps {
  onDone: () => void;
  onCancel?: () => void;
}

export function NewInterview({ onDone, onCancel }: NewInterviewProps) {
  const {
    resumeText: savedResume,
    resumeFileName: savedResumeName,
    jobDescription: savedJd,
    updateContext,
    isHydrated,
  } = useInterviewContext();
  const { clearTranscription } = useTranscription();

  const [resume, setResume] = useState("");
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [jd, setJd] = useState("");
  const [lastJd, setLastJd] = useState("");
  const [seeded, setSeeded] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api.windowSetIgnoreMouseEvents?.(false)?.catch(() => {});
    api.windowSetResizable?.(true);
    void api.windowSetSize(1180, 680);
  }, []);

  useEffect(() => {
    if (seeded || !isHydrated) return;
    setResume(savedResume ?? "");
    setResumeName(savedResumeName);
    setLastJd(savedJd);
    setSeeded(true);
  }, [seeded, isHydrated, savedResume, savedResumeName, savedJd]);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setIsParsing(true);
    try {
      const { text, fileName } = await parseResumeFile(file);
      setResume(text.slice(0, MAX_FIELD_CHARS));
      setResumeName(fileName);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setIsParsing(false);
    }
  };

  const canStart =
    resume.trim().length > 0 && jd.trim().length > 0 && !saving && !isParsing;

  const start = async () => {
    setError(null);
    setSaving(true);
    try {
      const ok = await updateContext({
        resumeText: resume.trim(),
        resumeFileName: resumeName ?? "Pasted resume",
        jobDescription: jd.trim(),
      });
      if (!ok) throw new Error("Could not save your resume and job description.");
      clearTranscription();
      onDone();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-clickable
      className="fixed inset-0 z-[60] flex justify-center overflow-y-auto bg-surface-base/95 px-4 pb-8 pt-12"
    >
      <div className="h-fit w-full max-w-2xl rounded-lg border border-border-subtle bg-surface-raised p-5 shadow-lg">
        <div className="mb-4">
          <h1 className="m-0 text-base font-semibold tracking-tight text-text-primary">
            New interview
          </h1>
          <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
            Add your resume and the job description for this interview. Every
            answer in this session is tailored to them.
          </p>
        </div>

        {!seeded ? (
          <div className="flex items-center gap-2 py-10 text-[12px] text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            Loading your last resume…
          </div>
        ) : (
          <>
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="flex items-center gap-1.5 text-[12px]">
                  <FileText className="h-3.5 w-3.5" /> Resume
                  {resumeName && (
                    <span className="font-normal text-text-tertiary">· {resumeName}</span>
                  )}
                </Label>
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => void handleFile(e)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="gap-1.5"
                    disabled={isParsing}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {isParsing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload PDF / DOCX / TXT
                  </Button>
                  {resume && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setResume("");
                        setResumeName(null);
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
              <Textarea
                rows={7}
                maxLength={MAX_FIELD_CHARS}
                placeholder="Upload your resume, or paste its text here."
                value={resume}
                onChange={(e) => {
                  setResume(e.target.value);
                  if (!resumeName) setResumeName("Pasted resume");
                }}
                className="text-[12px]"
              />
            </section>

            <section className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="jd" className="text-[12px]">
                  Job description
                </Label>
                {lastJd && jd.trim().length === 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-[11px]"
                    onClick={() => setJd(lastJd)}
                  >
                    Use last JD
                  </Button>
                )}
              </div>
              <Textarea
                id="jd"
                rows={7}
                maxLength={MAX_FIELD_CHARS}
                placeholder="Paste the full job description for the role you're interviewing for."
                value={jd}
                onChange={(e) => setJd(e.target.value)}
                className="text-[12px]"
              />
            </section>
          </>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={!canStart}
            onClick={() => void start()}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {saving ? "Saving…" : "Start interview"}
          </Button>
        </div>
        {error && <p className="mt-2 text-[12px] text-destructive">{error}</p>}
      </div>
    </div>
  );
}
