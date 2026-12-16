
"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

type Meeting = {
  id: string;
  title: string;
  meeting_code: string;
  status: string;
  join_mode: string;
  is_locked: boolean;
};

type ParticipantStatus = "waiting" | "admitted" | "rejected" | null;

export default function MeetingPage() {
  const params = useParams();
  const router = useRouter();
  const code = params.code as string;

  const [loading, setLoading] = useState(true);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [participantStatus, setParticipantStatus] =
    useState<ParticipantStatus>(null);

  const [joining, setJoining] = useState(false);
  const [entering, setEntering] = useState(false);
  const [entered, setEntered] = useState(false);

  const [errorMessage, setErrorMessage] = useState("");
  const [joinMessage, setJoinMessage] = useState("");
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    async function getMeeting() {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        router.push("/login");
        return;
      }

      const { data, error } = await supabase
        .from("meetings")
        .select("id, title, meeting_code, status, join_mode, is_locked")
        .eq("meeting_code", code.toUpperCase())
        .single();

      if (error || !data) {
        setErrorMessage("Meeting not found. Please check the meeting link.");
        setLoading(false);
        return;
      }

      if (data.status !== "active") {
        setErrorMessage("This meeting has already ended.");
        setLoading(false);
        return;
      }

      setMeeting(data as Meeting);

      const { data: participant, error: participantError } =
        await supabase
          .from("meeting_participants")
          .select("participant_status")
          .eq("meeting_id", data.id)
          .eq("user_id", authData.user.id)
          .maybeSingle();

      if (participantError) {
        console.error("Participant status error:", participantError);
        setErrorMessage("Unable to check your meeting access.");
        setLoading(false);
        return;
      }

      setParticipantStatus(
        participant?.participant_status ?? null
      );

      setLoading(false);
    }

    getMeeting();
  }, [code, router]);

  async function handleJoinMeeting() {
    setJoining(true);
    setJoinMessage("");
    setJoinError("");

    try {
      const { data, error } = await supabase.rpc(
        "request_to_join_meeting",
        {
          p_meeting_code: code.toUpperCase(),
        }
      );

      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const status =
        typeof result === "string" ? result : result?.status;

      if (status === "waiting") {
        setParticipantStatus("waiting");
        setJoinMessage(
          "Your request has been sent. Please wait for the host to approve you."
        );
      } else if (status === "admitted") {
        setParticipantStatus("admitted");
        setJoinMessage("You have been admitted! You can enter the meeting now.");
      } else {
        throw new Error("Unexpected response from the meeting service.");
      }
    } catch (error) {
      console.error("Join meeting error:", error);
      setJoinError(
        error instanceof Error
          ? error.message
          : "Unable to join the meeting."
      );
    } finally {
      setJoining(false);
    }
  }

  async function handleEnterMeeting() {
    if (!meeting) return;

    setEntering(true);
    setJoinError("");

    try {
      const { error } = await supabase.rpc("enter_meeting", {
        p_meeting_id: meeting.id,
      });

      if (error) throw error;

      setEntered(true);
    } catch (error) {
      console.error("Enter meeting error:", error);
      setJoinError(
        error instanceof Error
          ? error.message
          : "Unable to enter the meeting."
      );
    } finally {
      setEntering(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <p>Loading meeting...</p>
      </main>
    );
  }

  if (errorMessage) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center bg-gray-100 p-6">
        <h1 className="text-3xl font-bold text-red-600 mb-4">
          Unable to Open Meeting
        </h1>

        <p className="text-gray-700 mb-6">{errorMessage}</p>

        <button
          onClick={() => router.push("/dashboard")}
          className="bg-blue-600 text-white px-6 py-3 rounded-lg"
        >
          Back to Dashboard
        </button>
      </main>
    );
  }

  if (!meeting) return null;

  return (
    <main className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      <section className="bg-white max-w-lg w-full p-8 rounded-xl shadow">
        <h1 className="text-3xl font-bold text-blue-600 mb-6">
          MentorConnect
        </h1>

        <h2 className="text-2xl font-bold mb-3">
          {meeting.title}
        </h2>

        <p className="text-gray-600 mb-2">
          Meeting Code: {meeting.meeting_code}
        </p>

        <p className="text-gray-600 mb-2">
          Access Mode:{" "}
          {meeting.join_mode === "approval"
            ? "Host approval required"
            : "Anyone with the meeting code"}
        </p>

        <p className="text-gray-600 mb-6">
          Meeting Status: Active
        </p>

        {entered ? (
          <div className="bg-green-50 border border-green-300 rounded-lg p-5">
            <h3 className="text-xl font-bold text-green-700">
              You have entered the meeting!
            </h3>
            <p className="text-gray-700 mt-2">
              Your meeting entry is recorded. The live meeting room interface is the next development step.
            </p>
          </div>
        ) : participantStatus === "waiting" ? (
          <p className="text-orange-600 font-medium mb-4">
            Your request is waiting for host approval.
          </p>
        ) : participantStatus === "rejected" ? (
          <p className="text-red-600 font-medium mb-4">
            Your request was rejected by the host.
          </p>
        ) : participantStatus === "admitted" ? (
          <>
            {meeting.is_locked && (
              <p className="text-orange-600 mb-4">
                The meeting is locked. You are already admitted, so you can still enter.
              </p>
            )}

            <button
              onClick={handleEnterMeeting}
              disabled={entering}
              className="w-full bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              {entering ? "Entering..." : "Enter Meeting"}
            </button>
          </>
        ) : meeting.is_locked ? (
          <p className="text-red-600 font-medium mb-4">
            This meeting is locked. New participants cannot join.
          </p>
        ) : (
          <>
            <p className="text-green-600 font-medium mb-4">
              This meeting is available to join.
            </p>

            <button
              onClick={handleJoinMeeting}
              disabled={joining}
              className="w-full bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {joining ? "Requesting..." : "Join Meeting"}
            </button>
          </>
        )}

        {joinMessage && (
          <p className="text-green-700 mt-4">{joinMessage}</p>
        )}

        {joinError && (
          <p className="text-red-600 mt-4">{joinError}</p>
        )}

        <button
          onClick={() => router.push("/dashboard")}
          className="mt-4 w-full bg-gray-200 text-gray-800 px-6 py-3 rounded-lg hover:bg-gray-300"
        >
          Back to Dashboard
        </button>
      </section>
    </main>
  );
}
