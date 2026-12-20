
"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "../../lib/supabase";

type SavedCode = {
  code: string;
  language: string;
  saved_at: string;
};

export default function SavedCodePage() {
  const params = useParams();
  const meetingCode = params.code as string;

  const [savedCode, setSavedCode] = useState<SavedCode | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    async function loadSavedCode() {
      try {
        setLoading(true);
        setMessage("");

        // Check logged-in user
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError) throw authError;

        if (!authData.user) {
          throw new Error("Please log in to view saved code.");
        }

        // Find meeting using meeting code
        const { data: meeting, error: meetingError } = await supabase
          .from("meetings")
          .select("id")
          .eq("meeting_code", meetingCode)
          .maybeSingle();

        if (meetingError) {
          console.error("Meeting lookup error:", meetingError);
          throw new Error(meetingError.message);
        }

        if (!meeting) {
          throw new Error(
            "Meeting not found or you do not have permission to access it."
          );
        }

        // Fetch saved code
        const { data, error } = await supabase
          .from("meeting_code_saves")
          .select("code, language, saved_at")
          .eq("meeting_id", meeting.id)
          .maybeSingle();

        if (error) {
          console.error("Saved code lookup error:", error);
          throw new Error(error.message);
        }

        if (!data) {
          throw new Error("No saved code found for this meeting.");
        }

        setSavedCode(data);
      } catch (error) {
        console.error("Load saved code error:", error);

        setMessage(
          error instanceof Error
            ? error.message
            : "Unable to load saved code."
        );
      } finally {
        setLoading(false);
      }
    }

    if (meetingCode) {
      loadSavedCode();
    }
  }, [meetingCode]);

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-950 p-8 text-white">
        Loading saved code...
      </main>
    );
  }

  if (!savedCode) {
    return (
      <main className="min-h-screen bg-gray-950 p-8 text-white">
        <h1 className="mb-4 text-2xl font-bold">
          Saved Meeting Code
        </h1>

        <p className="text-red-400">{message}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-950 p-8 text-white">
      <h1 className="mb-2 text-3xl font-bold">
        Saved Meeting Code
      </h1>

      <p className="mb-6 text-gray-400">
        Meeting Code: {meetingCode}
      </p>

      <div className="mb-4 flex items-center justify-between">
        <span className="rounded bg-gray-800 px-3 py-1 text-sm">
          {savedCode.language}
        </span>

        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(savedCode.code);
              alert("Code copied successfully!");
            } catch {
              alert("Unable to copy code.");
            }
          }}
          className="rounded bg-blue-600 px-4 py-2 font-medium text-white"
        >
          Copy Code
        </button>
      </div>

      <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-black p-5 text-green-400">
        <code>{savedCode.code}</code>
      </pre>

      <p className="mt-4 text-sm text-gray-400">
        Saved on: {new Date(savedCode.saved_at).toLocaleString()}
      </p>
    </main>
  );
}
