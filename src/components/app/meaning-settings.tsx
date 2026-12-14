/**
 * The "Search by meaning" switch and what it is doing.
 *
 * Says before anything is downloaded what will be downloaded, from where and how big,
 * because that is the one thing this switch does that nothing else in the app does.
 */
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/primitives";
import { useMeaningStatus } from "@/hooks/useMeaning";
import { meaningStore, type MeaningStatus } from "@/lib/meaning/meaning-store";
import { MEANING_MODEL } from "@/lib/meaning/model-files";
import { Note, Toggle } from "./settings-atoms";

/**
 * One line on what search by meaning is doing, and the tone to show it in, or `null` while it is
 * off. Kept apart from the component so the wording can be tested on its own.
 */
export function describeMeaning(status: MeaningStatus): { text: string; tone: "neutral" | "success" | "danger" } | null {
  switch (status.phase) {
    case "off":
      return null;
    case "downloading":
      return { text: `Downloading the model: ${Math.round(status.progress * 100)}%`, tone: "neutral" };
    case "loading":
      return { text: "Loading the model from this device…", tone: "neutral" };
    case "indexing":
      return { text: "Reading your bookmarks…", tone: "neutral" };
    case "ready":
      return {
        text: `On. ${status.indexed.toLocaleString()} bookmark${status.indexed === 1 ? "" : "s"} can be found by meaning.`,
        tone: "success",
      };
    case "failed":
      return { text: status.error ?? "Search by meaning couldn't start.", tone: "danger" };
  }
}

/** The switch, the download notice, and progress or recovery controls for each phase. */
export function MeaningSettings({ enabled, onChange }: { enabled: boolean; onChange: (enabled: boolean) => void }) {
  const status = useMeaningStatus();
  const described = enabled ? describeMeaning(status) : null;

  return (
    <>
      <Toggle
        label="Search by meaning"
        hint={
          <>
            Also finds bookmarks that say the same thing in other words, like a budget airline for “cheap flights”. Switching it on
            downloads a {MEANING_MODEL.megabytes} MB model (
            <a href={MEANING_MODEL.page} target="_blank" rel="noreferrer">
              {MEANING_MODEL.name}
            </a>
            , {MEANING_MODEL.licence} licence) from Hugging Face once. It then runs on this device: nothing you save or search is
            sent anywhere.
          </>
        }
        checked={enabled}
        onChange={onChange}
      />
      {described ? (
        <Note tone={described.tone}>
          <div className="flex flex-col gap-2">
            <span>{described.text}</span>
            {status.phase === "downloading" ? <Progress value={status.progress * 100} aria-label="Model download" /> : null}
            {status.phase === "failed" ? (
              <div>
                <Button size="sm" variant="outline" onClick={() => void meaningStore.start()}>
                  Try again
                </Button>
              </div>
            ) : null}
            {status.phase === "ready" ? (
              <div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onChange(false);
                    void meaningStore.forget();
                  }}
                >
                  Turn off and remove the model
                </Button>
              </div>
            ) : null}
          </div>
        </Note>
      ) : null}
    </>
  );
}
