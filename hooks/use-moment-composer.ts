import { useState } from "react";
import { moodOptions, type Mood } from "@/lib/hami-context";

/** Shared Today-moment composer state used by the Home and Today sheets. */
export function useMomentComposer(defaultMood: Mood = moodOptions[0]) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [selectedMood, setSelectedMood] = useState<Mood>(defaultMood);

  const reset = () => {
    setTitle("");
    setDetail("");
  };

  const saveMoment = (addUpdate: (title: string, detail: string, mood: Mood) => void | Promise<unknown>, onSaved: () => void) => {
    if (!title.trim()) return;
    const finish = () => {
      reset();
      onSaved();
    };
    let result: void | Promise<unknown>;
    try {
      result = addUpdate(title.trim(), detail.trim() || "A little moment from today.", selectedMood);
    } catch {
      return;
    }
    // Async adders surface their own errors (Alert) and only resolve on success.
    if (result instanceof Promise) void result.then(finish, () => {});
    else finish();
  };

  return { title, setTitle, detail, setDetail, selectedMood, setSelectedMood, saveMoment, reset };
}
