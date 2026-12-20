
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

type PendingRequest = {
  meeting_id: string;
  user_id: string;
  requested_at: string;
  meeting_title: string;
  meeting_code: string;
};

type ActiveMeeting = {
  id: string;
  title: string;
  meeting_code: string;
  is_locked: boolean;
};

type MeetingParticipant = {
  meeting_id: string;
  user_id: string;
  participant_status: string;
  connection_status: string;
};

export default function Dashboard() {
  const [fullName, setFullName] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState("");
  const [joinMode, setJoinMode] = useState("approval");

  const [creating, setCreating] = useState(false);
  const [meetingCode, setMeetingCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinMessage, setJoinMessage] = useState("");
  const [joinError, setJoinError] = useState("");

  const [pendingRequests, setPendingRequests] = useState<PendingRequest[]>([]);
  const [requestLoading, setRequestLoading] = useState(false);
  const [processingUser, setProcessingUser] = useState("");

  const [activeMeetings, setActiveMeetings] = useState<ActiveMeeting[]>([]);
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [meetingAction, setMeetingAction] = useState("");
  const [removingUser, setRemovingUser] = useState("");

  const router = useRouter();

  async function loadPendingRequests() {
    setRequestLoading(true);

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!authData.user) return;

      const { data: meetings, error: meetingError } = await supabase
        .from("meetings")
        .select("id, title, meeting_code, is_locked")
        .eq("host_id", authData.user.id)
        .eq("status", "active");

      if (meetingError) throw meetingError;

      setActiveMeetings(meetings || []);

      if (!meetings || meetings.length === 0) {
        setPendingRequests([]);
        setParticipants([]);
        return;
      }

      const meetingIds = meetings.map((meeting) => meeting.id);

      const { data: requests, error: requestError } = await supabase
        .from("meeting_participants")
        .select("meeting_id, user_id, requested_at")
        .eq("participant_status", "waiting")
        .in("meeting_id", meetingIds)
        .order("requested_at", { ascending: true });

      if (requestError) throw requestError;

      setPendingRequests(
        (requests || []).map((request) => {
          const meeting = meetings.find(
            (item) => item.id === request.meeting_id
          );

          return {
            meeting_id: request.meeting_id,
            user_id: request.user_id,
            requested_at: request.requested_at,
            meeting_title: meeting?.title || "Meeting",
            meeting_code: meeting?.meeting_code || "",
          };
        })
      );

      const { data: participantData, error: participantError } =
        await supabase
          .from("meeting_participants")
          .select(
            "meeting_id, user_id, participant_status, connection_status"
          )
          .eq("participant_status", "admitted")
          .in("meeting_id", meetingIds);

      if (participantError) throw participantError;

      setParticipants(participantData || []);
    } catch (error) {
      console.error("Load dashboard data error:", error);
    } finally {
      setRequestLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function getProfile() {
      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          router.push("/login");
          return;
        }

        const user = authData.user;
        setCurrentUserId(user.id);

        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) {
          console.error("Profile fetch error:", profileError);
        }

        const metadata = user.user_metadata || {};

        const profileName =
          typeof profile?.full_name === "string"
            ? profile.full_name.trim()
            : "";

        const metadataName =
          typeof metadata.full_name === "string"
            ? metadata.full_name.trim()
            : typeof metadata.name === "string"
              ? metadata.name.trim()
              : "";

        const emailName = user.email
          ? user.email.split("@")[0].replace(/[._-]/g, " ")
          : "";

        const displayName =
          profileName || metadataName || emailName || "User";

        if (cancelled) return;

        setFullName(displayName);

        await loadPendingRequests();
      } catch (error) {
        console.error("Dashboard initialization error:", error);
        if (!cancelled) setFullName("User");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    getProfile();

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  async function handleCreateMeeting() {
    setErrorMessage("");
    setSuccessMessage("");
    setMeetingCode("");

    if (!title.trim()) {
      setErrorMessage("Please enter a meeting title.");
      return;
    }

    setCreating(true);

    try {
      const { data, error } = await supabase.rpc("create_meeting", {
        p_title: title.trim(),
        p_join_mode: joinMode,
      });

      if (error) throw error;

      const meeting = Array.isArray(data) ? data[0] : data;

      if (!meeting?.meeting_code) {
        throw new Error("No meeting code was returned.");
      }

      const code = String(meeting.meeting_code);

      setMeetingCode(code);
      setTitle("");
      setSuccessMessage("Meeting created successfully!");

      await loadPendingRequests();
    } catch (error) {
      console.error("Create meeting error:", error);

      setErrorMessage(
        error instanceof Error ? error.message : "Unable to create meeting."
      );
    } finally {
      setCreating(false);
    }
  }

  function handleOpenWorkspace(code: string) {
    router.push(`/meeting/${encodeURIComponent(code)}/room`);
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(meetingCode);
      setSuccessMessage("Meeting code copied successfully!");
    } catch {
      setErrorMessage("Unable to copy the meeting code.");
    }
  }

  async function waitForAdmission(code: string, userId: string) {
    const { data: meeting, error: meetingError } = await supabase
      .from("meetings")
      .select("id")
      .eq("meeting_code", code)
      .single();

    if (meetingError || !meeting) {
      throw new Error("Unable to find this meeting.");
    }

    setJoinMessage("Waiting for the host to approve your request...");

    for (let attempt = 0; attempt < 300; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));

      const { data: participant, error } = await supabase
        .from("meeting_participants")
        .select("participant_status")
        .eq("meeting_id", meeting.id)
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        console.error("Admission check error:", error);
        continue;
      }

      if (participant?.participant_status === "admitted") {
        setJoinMessage("Host admitted you. Opening workspace...");
        router.push(`/meeting/${encodeURIComponent(code)}/room`);
        return;
      }

      if (participant?.participant_status === "rejected") {
        setJoinMessage("");
        setJoinError("Your request was rejected by the host.");
        return;
      }
    }

    setJoinMessage("");
    setJoinError("Approval timed out. Please try joining again.");
  }

  async function handleJoinMeeting() {
    setJoinMessage("");
    setJoinError("");

    const code = joinCode.trim().toUpperCase();

    if (!code) {
      setJoinError("Please enter a meeting code.");
      return;
    }

    setJoining(true);

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        throw new Error("Please log in again.");
      }

      const { data, error } = await supabase.rpc(
        "request_to_join_meeting",
        { p_meeting_code: code }
      );

      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const status = typeof result === "string" ? result : result?.status;

      if (status === "admitted") {
        setJoinMessage("You are admitted. Opening workspace...");
        router.push(`/meeting/${encodeURIComponent(code)}/room`);
        return;
      }

      if (status === "waiting") {
        await waitForAdmission(code, authData.user.id);
        return;
      }

      throw new Error("Unexpected response from the meeting service.");
    } catch (error) {
      console.error("Join meeting error:", error);

      setJoinError(
        error instanceof Error ? error.message : "Unable to join the meeting."
      );
    } finally {
      setJoining(false);
    }
  }

  async function handleRequestDecision(
    meetingId: string,
    userId: string,
    decision: "admitted" | "rejected"
  ) {
    setProcessingUser(userId);

    try {
      const { error } = await supabase.rpc("respond_to_join_request", {
        p_meeting_id: meetingId,
        p_user_id: userId,
        p_decision: decision,
      });

      if (error) throw error;

      await loadPendingRequests();
    } catch (error) {
      console.error("Request decision error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Unable to process the request."
      );
    } finally {
      setProcessingUser("");
    }
  }

  async function handleToggleLock(meeting: ActiveMeeting) {
    setMeetingAction(meeting.id);

    try {
      const { error } = await supabase.rpc("set_meeting_lock", {
        p_meeting_id: meeting.id,
        p_is_locked: !meeting.is_locked,
      });

      if (error) throw error;

      await loadPendingRequests();
    } catch (error) {
      console.error("Meeting lock error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Unable to change meeting lock."
      );
    } finally {
      setMeetingAction("");
    }
  }

  async function handleEndMeeting(meeting: ActiveMeeting) {
    const confirmed = window.confirm(
      `Are you sure you want to end "${meeting.title}"? All participants will be disconnected.`
    );

    if (!confirmed) return;

    setMeetingAction(meeting.id);

    try {
      const { error } = await supabase.rpc("end_meeting", {
        p_meeting_id: meeting.id,
      });

      if (error) throw error;

      await loadPendingRequests();
      alert("Meeting ended successfully.");
    } catch (error) {
      console.error("End meeting error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Unable to end the meeting."
      );
    } finally {
      setMeetingAction("");
    }
  }

  async function handleRemoveParticipant(
    meetingId: string,
    userId: string
  ) {
    if (userId === currentUserId) {
      alert("The host cannot remove themselves.");
      return;
    }

    const confirmed = window.confirm(
      "Are you sure you want to remove this participant from the meeting?"
    );

    if (!confirmed) return;

    setRemovingUser(userId);

    try {
      const { error } = await supabase.rpc("remove_meeting_participant", {
        p_meeting_id: meetingId,
        p_user_id: userId,
      });

      if (error) throw error;

      await loadPendingRequests();
      alert("Participant removed successfully.");
    } catch (error) {
      console.error("Remove participant error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Unable to remove the participant."
      );
    } finally {
      setRemovingUser("");
    }
  }

  if (loading) {
    return <p className="p-10">Loading dashboard...</p>;
  }

  return (
    <main className="min-h-screen bg-gray-100 p-8">
      <nav className="flex justify-between items-center mb-10">
        <h1 className="text-3xl font-bold text-blue-600">
          MentorConnect
        </h1>

        <button
          onClick={handleLogout}
          className="bg-red-600 text-white px-5 py-2 rounded-lg hover:bg-red-700"
        >
          Logout
        </button>
      </nav>

      <h2 className="text-3xl font-bold mb-2">
        Welcome, {fullName}!
      </h2>

      <p className="text-gray-600 mb-8">
        Create a meeting or join an existing meeting.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl">
        <section className="bg-white p-8 rounded-xl shadow">
          <h3 className="text-2xl font-bold mb-3">
            Create Meeting
          </h3>

          <p className="text-gray-600 mb-6">
            Create a meeting and share its code with participants.
          </p>

          <label className="block font-medium mb-2">
            Meeting Title
          </label>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Enter meeting title"
            className="w-full border border-gray-300 rounded-lg p-3 mb-5"
          />

          <label className="block font-medium mb-2">
            Who can join?
          </label>

          <select
            value={joinMode}
            onChange={(e) => setJoinMode(e.target.value)}
            className="w-full border border-gray-300 rounded-lg p-3 mb-5"
          >
            <option value="approval">Require host approval</option>
            <option value="everyone">Anyone with the meeting code</option>
          </select>

          <button
            onClick={handleCreateMeeting}
            disabled={creating}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {creating ? "Creating Meeting..." : "Create Meeting"}
          </button>

          {errorMessage && (
            <p className="text-red-600 mt-4">{errorMessage}</p>
          )}

          {successMessage && (
            <p className="text-green-600 mt-4">{successMessage}</p>
          )}

          {meetingCode && (
            <div className="mt-6 border border-green-300 bg-green-50 p-5 rounded-lg">
              <h4 className="font-bold text-lg mb-2">
                Meeting Created Successfully!
              </h4>

              <p className="text-gray-700 mb-2">
                Share this meeting code with participants:
              </p>

              <p className="text-2xl font-bold tracking-wider text-blue-700">
                {meetingCode}
              </p>

              <div className="flex flex-wrap gap-3 mt-4">
                <button
                  onClick={handleCopyCode}
                  className="bg-gray-800 text-white px-4 py-2 rounded-lg hover:bg-gray-900"
                >
                  Copy Meeting Code
                </button>

                <button
                  onClick={() => handleOpenWorkspace(meetingCode)}
                  className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700"
                >
                  Open Workspace
                </button>
              </div>

              <p className="text-sm text-gray-600 mt-3">
                You can stay on this dashboard and open your workspace whenever you are ready.
              </p>
            </div>
          )}
        </section>

        <section className="bg-white p-8 rounded-xl shadow">
          <h3 className="text-2xl font-bold mb-3">
            Join Meeting
          </h3>

          <p className="text-gray-600 mb-6">
            Enter the meeting code shared by the host.
          </p>

          <label className="block font-medium mb-2">
            Meeting Code
          </label>

          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Enter meeting code"
            className="w-full border border-gray-300 rounded-lg p-3 mb-5"
          />

          <button
            onClick={handleJoinMeeting}
            disabled={joining}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {joining ? "Joining / Waiting..." : "Join Meeting"}
          </button>

          {joinError && (
            <p className="text-red-600 mt-4">{joinError}</p>
          )}

          {joinMessage && (
            <p className="text-green-700 mt-4">{joinMessage}</p>
          )}
        </section>
      </div>

      <section className="bg-white p-8 rounded-xl shadow max-w-5xl mt-8">
        <h3 className="text-2xl font-bold mb-5">
          My Active Meetings
        </h3>

        {activeMeetings.length === 0 ? (
          <p className="text-gray-600">No active meetings.</p>
        ) : (
          <div className="space-y-4">
            {activeMeetings.map((meeting) => {
              const meetingParticipants = participants.filter(
                (participant) => participant.meeting_id === meeting.id
              );

              return (
                <div
                  key={meeting.id}
                  className="border border-gray-200 rounded-lg p-5"
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <h4 className="font-bold text-lg">
                        {meeting.title}
                      </h4>

                      <p className="text-gray-600 mt-1">
                        Meeting Code: {meeting.meeting_code}
                      </p>

                      <p
                        className={`font-medium mt-2 ${
                          meeting.is_locked
                            ? "text-red-600"
                            : "text-green-600"
                        }`}
                      >
                        {meeting.is_locked ? "Locked" : "Unlocked"}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        onClick={() =>
                          handleOpenWorkspace(meeting.meeting_code)
                        }
                        className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700"
                      >
                        Open Workspace
                      </button>

                      <button
                        onClick={() => handleToggleLock(meeting)}
                        disabled={meetingAction === meeting.id}
                        className={`px-5 py-2 rounded-lg text-white disabled:opacity-50 ${
                          meeting.is_locked
                            ? "bg-green-600 hover:bg-green-700"
                            : "bg-orange-600 hover:bg-orange-700"
                        }`}
                      >
                        {meetingAction === meeting.id
                          ? "Updating..."
                          : meeting.is_locked
                            ? "Unlock Meeting"
                            : "Lock Meeting"}
                      </button>

                      <button
                        onClick={() => handleEndMeeting(meeting)}
                        disabled={meetingAction === meeting.id}
                        className="bg-red-600 text-white px-5 py-2 rounded-lg hover:bg-red-700 disabled:opacity-50"
                      >
                        {meetingAction === meeting.id
                          ? "Processing..."
                          : "End Meeting"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-6 border-t pt-4">
                    <h5 className="font-bold mb-3">
                      Participants ({meetingParticipants.length})
                    </h5>

                    {meetingParticipants.length === 0 ? (
                      <p className="text-gray-500">
                        No admitted participants.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {meetingParticipants.map((participant) => (
                          <div
                            key={participant.user_id}
                            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border rounded-lg p-3"
                          >
                            <div>
                              <p className="font-medium break-all">
                                User ID: {participant.user_id}
                              </p>

                              <p
                                className={`text-sm ${
                                  participant.connection_status === "joined"
                                    ? "text-green-600"
                                    : "text-gray-500"
                                }`}
                              >
                                {participant.connection_status === "joined"
                                  ? "Joined"
                                  : "Left"}
                              </p>
                            </div>

                            <button
                              onClick={() =>
                                handleRemoveParticipant(
                                  meeting.id,
                                  participant.user_id
                                )
                              }
                              disabled={
                                removingUser === participant.user_id ||
                                participant.user_id === currentUserId
                              }
                              className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 disabled:opacity-50"
                            >
                              {removingUser === participant.user_id
                                ? "Removing..."
                                : participant.user_id === currentUserId
                                  ? "Host"
                                  : "Remove"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="bg-white p-8 rounded-xl shadow max-w-5xl mt-8">
        <div className="flex justify-between items-center mb-5">
          <h3 className="text-2xl font-bold">
            Pending Join Requests
          </h3>

          <button
            onClick={loadPendingRequests}
            disabled={requestLoading}
            className="bg-gray-800 text-white px-4 py-2 rounded-lg hover:bg-gray-900 disabled:opacity-50"
          >
            {requestLoading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {requestLoading ? (
          <p className="text-gray-600">Loading requests...</p>
        ) : pendingRequests.length === 0 ? (
          <p className="text-gray-600">
            No pending join requests.
          </p>
        ) : (
          <div className="space-y-4">
            {pendingRequests.map((request) => (
              <div
                key={`${request.meeting_id}-${request.user_id}`}
                className="border border-gray-200 rounded-lg p-5"
              >
                <h4 className="font-bold text-lg">
                  {request.meeting_title}
                </h4>

                <p className="text-gray-600 mt-1">
                  Meeting Code: {request.meeting_code}
                </p>

                <p className="text-gray-600 mt-1 break-all">
                  Participant ID: {request.user_id.slice(0, 8)}...
                </p>

                <div className="flex gap-3 mt-4">
                  <button
                    onClick={() =>
                      handleRequestDecision(
                        request.meeting_id,
                        request.user_id,
                        "admitted"
                      )
                    }
                    disabled={processingUser === request.user_id}
                    className="bg-green-600 text-white px-5 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50"
                  >
                    {processingUser === request.user_id
                      ? "Processing..."
                      : "Admit"}
                  </button>

                  <button
                    onClick={() =>
                      handleRequestDecision(
                        request.meeting_id,
                        request.user_id,
                        "rejected"
                      )
                    }
                    disabled={processingUser === request.user_id}
                    className="bg-red-600 text-white px-5 py-2 rounded-lg hover:bg-red-700 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
