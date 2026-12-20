
"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Peer from "simple-peer";
import type { Instance, SignalData } from "simple-peer";
import * as Y from "yjs";
import { supabase } from "../../../lib/supabase";
import CodeEditor from "../../../components/CodeEditor";

type Meeting = {
  id: string;
  title: string;
  host_id: string;
  status: string;
  is_locked: boolean;
  started_at: string | null;
  created_at: string;
};

type ChatMessage = {
  id: string;
  meeting_id: string;
  sender_id: string;
  content: string;
  sent_at: string;
  sender_name?: string;
};

type Participant = {
  user_id: string;
  participant_status: string;
};

type RemoteCursor = {
  userId: string;
  name: string;
  lineNumber: number;
  column: number;
} | null;

const DEFAULT_CODE =
  "// Welcome to MentorConnect!\n// Start writing your code here.\n";

function formatDuration(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));

  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

export default function MeetingRoom() {
  const params = useParams();
  const router = useRouter();
  const code = params.code as string;

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const peerRef = useRef<Instance | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const startedRef = useRef(false);
  const remoteEndHandledRef = useRef(false);
  const pendingSignalsRef = useRef<SignalData[]>([]);
  const lastCursorBroadcastRef = useRef(0);

  const yDocRef = useRef<Y.Doc | null>(null);
  const yTextRef = useRef<Y.Text | null>(null);
  const ySettingsRef = useRef<Y.Map<string> | null>(null);

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);
  const [clockNow, setClockNow] = useState(Date.now());

  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [connected, setConnected] = useState(false);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [message, setMessage] = useState("Connecting to meeting...");

  const [editorCode, setEditorCode] = useState(DEFAULT_CODE);
  const [editorLanguage, setEditorLanguage] = useState<
    "javascript" | "python"
  >("javascript");

  const [sharedOutput, setSharedOutput] = useState("");
  const [sharedOutputError, setSharedOutputError] = useState(false);

  const [remoteCursor, setRemoteCursor] = useState<RemoteCursor>(null);

  const [isHost, setIsHost] = useState(false);
  const [savingCode, setSavingCode] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [currentUserId, setCurrentUserId] = useState("");
  const [currentUserName, setCurrentUserName] = useState("Participant");

  const [isLocked, setIsLocked] = useState(false);
  const [pendingParticipants, setPendingParticipants] =
    useState<Participant[]>([]);
  const [admittedParticipants, setAdmittedParticipants] =
    useState<Participant[]>([]);
  const [hostActionLoading, setHostActionLoading] = useState(false);
  const [hostActionMessage, setHostActionMessage] = useState("");

  const [shareMessage, setShareMessage] = useState("");

  // Update the meeting duration every second.
  useEffect(() => {
    const interval = window.setInterval(() => {
      setClockNow(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  async function attachSenderNames(messages: ChatMessage[]) {
    if (messages.length === 0) return messages;

    const userIds = [...new Set(messages.map((item) => item.sender_id))];

    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", userIds);

    if (error) {
      console.error("Unable to load sender names:", error);

      return messages.map((item) => ({
        ...item,
        sender_name:
          item.sender_id === currentUserId
            ? currentUserName
            : "Participant",
      }));
    }

    const names = new Map(
      (profiles || []).map((profile) => [
        profile.id,
        profile.full_name || "Participant",
      ])
    );

    return messages.map((item) => ({
      ...item,
      sender_name:
        names.get(item.sender_id) ||
        (item.sender_id === currentUserId ? currentUserName : "Participant"),
    }));
  }

  async function loadHostParticipants(meetingId: string) {
    const { data, error } = await supabase
      .from("meeting_participants")
      .select("user_id, participant_status")
      .eq("meeting_id", meetingId);

    if (error) {
      console.error("Unable to load participants:", error);
      return;
    }

    const participants = (data || []) as Participant[];

    setPendingParticipants(
      participants.filter((p) => p.participant_status === "waiting")
    );

    setAdmittedParticipants(
      participants.filter((p) => p.participant_status === "admitted")
    );
  }

  function getMeetingLink() {
    return `${window.location.origin}/meeting/${encodeURIComponent(code)}`;
  }

  async function copyMeetingCode() {
    try {
      await navigator.clipboard.writeText(code);
      setShareMessage("Meeting code copied successfully!");
    } catch {
      setShareMessage("Unable to copy meeting code.");
    }
  }

  async function copyMeetingLink() {
    try {
      await navigator.clipboard.writeText(getMeetingLink());
      setShareMessage("Meeting link copied successfully!");
    } catch {
      setShareMessage("Unable to copy meeting link.");
    }
  }

  async function handleCursorChange(position: {
    lineNumber: number;
    column: number;
  }) {
    const channel = channelRef.current;

    if (!channel || !currentUserId) return;

    const now = Date.now();

    if (now - lastCursorBroadcastRef.current < 40) return;

    lastCursorBroadcastRef.current = now;

    try {
      await channel.send({
        type: "broadcast",
        event: "editor-cursor",
        payload: {
          userId: currentUserId,
          name: currentUserName,
          lineNumber: position.lineNumber,
          column: position.column,
        },
      });
    } catch (error) {
      console.error("Cursor broadcast failed:", error);
    }
  }

  async function handleRemoteMeetingEnd() {
    if (remoteEndHandledRef.current) return;

    remoteEndHandledRef.current = true;

    setMessage("The host ended this meeting. Returning to dashboard...");

    peerRef.current?.destroy();
    peerRef.current = null;

    const channel = channelRef.current;
    channelRef.current = null;

    if (channel) {
      await supabase.removeChannel(channel);
    }

    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    router.replace("/dashboard");
  }

  useEffect(() => {
    let mounted = true;
    let yDoc: Y.Doc | null = null;

    remoteEndHandledRef.current = false;

    async function startMeeting() {
      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          router.push("/login");
          return;
        }

        const userId = authData.user.id;
        setCurrentUserId(userId);

        const { data: currentProfile, error: profileError } =
          await supabase
            .from("profiles")
            .select("full_name")
            .eq("id", userId)
            .maybeSingle();

        if (profileError) {
          console.error("Profile loading error:", profileError);
        }

        const userName = currentProfile?.full_name || "Participant";
        setCurrentUserName(userName);

        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (!sessionData.session) {
          throw new Error(
            "Your login session has expired. Please log in again."
          );
        }

        await supabase.realtime.setAuth(
          sessionData.session.access_token
        );

        const { data: meetingData, error: meetingError } =
          await supabase
            .from("meetings")
            .select(
              "id, title, host_id, status, is_locked, started_at, created_at"
            )
            .eq("meeting_code", code.toUpperCase())
            .single();

        if (meetingError || !meetingData) {
          throw new Error("Meeting not found.");
        }

        if (meetingData.status !== "active") {
          throw new Error("This meeting has ended.");
        }

        const { data: participant, error: participantError } =
          await supabase
            .from("meeting_participants")
            .select("participant_status")
            .eq("meeting_id", meetingData.id)
            .eq("user_id", userId)
            .maybeSingle();

        if (participantError) throw participantError;

        const host = meetingData.host_id === userId;

        if (!host && participant?.participant_status !== "admitted") {
          throw new Error("You have not been admitted to this meeting.");
        }

        if (!mounted) return;

        setMeeting(meetingData as Meeting);
        setIsHost(host);
        setIsLocked(meetingData.is_locked);

        if (host) {
          await loadHostParticipants(meetingData.id);
        }

        const { data: previousMessages, error: chatLoadError } =
          await supabase
            .from("messages")
            .select("id, meeting_id, sender_id, content, sent_at")
            .eq("meeting_id", meetingData.id)
            .order("sent_at", { ascending: true });

        if (chatLoadError) {
          console.error("Chat loading error:", chatLoadError);
        } else if (mounted && previousMessages) {
          const messagesWithNames = await attachSenderNames(
            previousMessages as ChatMessage[]
          );

          if (mounted) {
            setChatMessages(messagesWithNames);
          }
        }

        yDoc = new Y.Doc();

        const sharedText = yDoc.getText("meeting-code");
        const sharedSettings = yDoc.getMap<string>("meeting-settings");

        yDocRef.current = yDoc;
        yTextRef.current = sharedText;
        ySettingsRef.current = sharedSettings;

        if (host) {
          if (sharedText.length === 0) {
            sharedText.insert(0, DEFAULT_CODE);
          }

          if (!sharedSettings.has("language")) {
            sharedSettings.set("language", "javascript");
          }
        }

        setEditorCode(sharedText.toString());

        const savedLanguage = sharedSettings.get("language");

        if (savedLanguage === "javascript" || savedLanguage === "python") {
          setEditorLanguage(savedLanguage);
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (!mounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        localStreamRef.current = stream;

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }

        const channel = supabase.channel(
          `meeting:${meetingData.id}`,
          {
            config: {
              private: true,
              presence: { key: userId },
              broadcast: { self: false },
            },
          }
        );

        channelRef.current = channel;

        channel.on("broadcast", { event: "meeting-ended" }, ({ payload }) => {
          if (!mounted) return;

          if (
            payload?.meetingId &&
            payload.meetingId !== meetingData.id
          ) {
            return;
          }

          void handleRemoteMeetingEnd();
        });

        yDoc.on("update", (update: Uint8Array, origin: unknown) => {
          if (origin === "remote" || !mounted) return;

          channel.send({
            type: "broadcast",
            event: "yjs-update",
            payload: { update: Array.from(update) },
          }).catch((error) => {
            console.error("Unable to broadcast editor update:", error);
          });
        });

        yDoc.on("update", () => {
          if (!mounted) return;

          setEditorCode(sharedText.toString());

          const language = sharedSettings.get("language");

          if (language === "javascript" || language === "python") {
            setEditorLanguage(language);
          }
        });

        channel.on("broadcast", { event: "yjs-update" }, ({ payload }) => {
          if (!mounted || !Array.isArray(payload?.update)) return;

          try {
            Y.applyUpdate(
              yDoc!,
              new Uint8Array(payload.update),
              "remote"
            );
          } catch (error) {
            console.error("Unable to apply editor update:", error);
          }
        });

        channel.on("broadcast", { event: "yjs-sync-request" }, async ({ payload }) => {
          if (!mounted || payload?.userId === userId) return;

          try {
            const state = Y.encodeStateAsUpdate(yDoc!);

            await channel.send({
              type: "broadcast",
              event: "yjs-sync-response",
              payload: {
                userId,
                update: Array.from(state),
              },
            });
          } catch (error) {
            console.error("Unable to send editor state:", error);
          }
        });

        channel.on("broadcast", { event: "yjs-sync-response" }, ({ payload }) => {
          if (!mounted || !Array.isArray(payload?.update)) return;

          try {
            Y.applyUpdate(
              yDoc!,
              new Uint8Array(payload.update),
              "remote"
            );
          } catch (error) {
            console.error("Unable to synchronize editor state:", error);
          }
        });

        channel.on("broadcast", { event: "editor-cursor" }, ({ payload }) => {
          if (!mounted || !payload || payload.userId === userId) return;

          if (
            typeof payload.lineNumber !== "number" ||
            typeof payload.column !== "number"
          ) {
            return;
          }

          setRemoteCursor({
            userId: payload.userId,
            name:
              typeof payload.name === "string"
                ? payload.name
                : "Participant",
            lineNumber: payload.lineNumber,
            column: payload.column,
          });
        });

        channel.on("broadcast", { event: "chat-message" }, ({ payload }) => {
          if (!mounted || !payload?.message) return;

          const incoming = payload.message as ChatMessage;

          setChatMessages((previous) => {
            if (previous.some((item) => item.id === incoming.id)) {
              return previous;
            }

            return [...previous, incoming];
          });
        });

        channel.on("broadcast", { event: "code-output" }, ({ payload }) => {
          if (!mounted || typeof payload?.output !== "string") return;

          setSharedOutput(payload.output);
          setSharedOutputError(Boolean(payload.isError));
        });

        channel.on("broadcast", { event: "signal" }, ({ payload }) => {
          const signal = payload?.signal as SignalData | undefined;

          if (!signal || !mounted) return;

          if (peerRef.current) {
            try {
              peerRef.current.signal(signal);
            } catch (error) {
              console.error("Unable to process WebRTC signal:", error);
            }
          } else {
            pendingSignalsRef.current.push(signal);
          }
        });

        channel.on("presence", { event: "sync" }, () => {
          const users = channel.presenceState();
          const userCount = Object.keys(users).length;

          console.log("Meeting participants detected:", userCount);

          channel.send({
            type: "broadcast",
            event: "yjs-sync-request",
            payload: { userId },
          }).catch((error) => {
            console.error("Editor sync request failed:", error);
          });

          if (userCount >= 2 && !startedRef.current) {
            startedRef.current = true;
            setMessage("Connecting video and audio...");

            const peer = new Peer({
              initiator: host,
              trickle: false,
              stream,
              config: {
                iceServers: [
                  { urls: "stun:stun.l.google.com:19302" },
                ],
              },
            });

            peerRef.current = peer;

            peer.on("signal", async (signal) => {
              try {
                const result = await channel.send({
                  type: "broadcast",
                  event: "signal",
                  payload: { signal },
                });

                if (result !== "ok") {
                  console.error("Signal broadcast result:", result);
                }
              } catch (error) {
                console.error("Signal sending failed:", error);
              }
            });

            peer.on("stream", (remoteStream) => {
              if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = remoteStream;
                remoteVideoRef.current.play().catch(() => {});
              }
            });

            peer.on("connect", () => {
              setConnected(true);
              setMessage("Connected successfully!");
            });

            peer.on("close", () => {
              setConnected(false);
              setMessage("Participant disconnected.");
            });

            peer.on("error", (error) => {
              console.error("WebRTC error:", error);
              setConnected(false);
              setMessage("Connection error. Please try again.");
            });

            const queuedSignals = [...pendingSignalsRef.current];
            pendingSignalsRef.current = [];

            queuedSignals.forEach((signal) => {
              try {
                peer.signal(signal);
              } catch (error) {
                console.error("Pending signal error:", error);
              }
            });
          }
        });

        await new Promise<void>((resolve, reject) => {
          channel.subscribe((status, error) => {
            console.log("SUPABASE CHANNEL STATUS:", status);

            if (error) {
              console.error("SUPABASE CHANNEL ERROR:", error);
            }

            if (status === "SUBSCRIBED") {
              resolve();
            } else if (
              status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT" ||
              status === "CLOSED"
            ) {
              reject(
                new Error(
                  `Channel failed: ${status}. ${
                    error?.message || "Check Supabase Realtime authorization."
                  }`
                )
              );
            }
          });
        });

        if (!mounted) return;

        await channel.track({
          user_id: userId,
          joined_at: new Date().toISOString(),
        });

        await channel.send({
          type: "broadcast",
          event: "yjs-sync-request",
          payload: { userId },
        });

        setMessage("Waiting for the other participant...");
        setLoading(false);
      } catch (error) {
        console.error("Meeting room error:", error);

        if (!mounted) return;

        setMessage(
          error instanceof Error
            ? error.message
            : "Unable to open meeting room."
        );

        setLoading(false);
      }
    }

    startMeeting();

    return () => {
      mounted = false;
      startedRef.current = false;
      pendingSignalsRef.current = [];

      peerRef.current?.destroy();
      peerRef.current = null;

      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }

      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;

      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;

      yDoc?.destroy();
      yDocRef.current = null;
      yTextRef.current = null;
      ySettingsRef.current = null;
    };
  }, [code, router]);

  // Backup: check the database in case the live end notification is missed.
  useEffect(() => {
    if (!meeting || isHost) return;

    const interval = window.setInterval(async () => {
      if (remoteEndHandledRef.current) return;

      const { data, error } = await supabase
        .from("meetings")
        .select("status")
        .eq("id", meeting.id)
        .maybeSingle();

      if (error) {
        console.error("Meeting status check failed:", error);
        return;
      }

      if (data?.status === "ended") {
        await handleRemoteMeetingEnd();
      }
    }, 3000);

    return () => window.clearInterval(interval);
  }, [meeting, isHost]);

  useEffect(() => {
    if (!isHost || !meeting) return;

    const interval = window.setInterval(() => {
      loadHostParticipants(meeting.id);
    }, 3000);

    return () => window.clearInterval(interval);
  }, [isHost, meeting]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  function handleEditorCodeChange(value: string) {
    const sharedText = yTextRef.current;
    if (!sharedText) return;

    const currentText = sharedText.toString();
    let start = 0;

    while (
      start < currentText.length &&
      start < value.length &&
      currentText[start] === value[start]
    ) {
      start++;
    }

    let oldEnd = currentText.length;
    let newEnd = value.length;

    while (
      oldEnd > start &&
      newEnd > start &&
      currentText[oldEnd - 1] === value[newEnd - 1]
    ) {
      oldEnd--;
      newEnd--;
    }

    if (oldEnd > start) {
      sharedText.delete(start, oldEnd - start);
    }

    if (newEnd > start) {
      sharedText.insert(start, value.slice(start, newEnd));
    }

    setEditorCode(value);
  }

  function handleLanguageChange(value: "javascript" | "python") {
    setEditorLanguage(value);
    ySettingsRef.current?.set("language", value);
  }

  async function handleSharedOutput(output: string, isError: boolean) {
    setSharedOutput(output);
    setSharedOutputError(isError);

    const channel = channelRef.current;
    if (!channel) return;

    try {
      const result = await channel.send({
        type: "broadcast",
        event: "code-output",
        payload: { output, isError },
      });

      if (result !== "ok") {
        console.error("Unable to synchronize code output:", result);
      }
    } catch (error) {
      console.error("Unable to broadcast code output:", error);
    }
  }

  async function sendChatMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const content = chatInput.trim();

    if (!content || !meeting || !currentUserId || sendingMessage) return;

    setSendingMessage(true);

    try {
      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        meeting_id: meeting.id,
        sender_id: currentUserId,
        content,
        sent_at: new Date().toISOString(),
        sender_name: currentUserName || "Participant",
      };

      const { error } = await supabase
        .from("messages")
        .insert({
          id: chatMessage.id,
          meeting_id: chatMessage.meeting_id,
          sender_id: chatMessage.sender_id,
          content: chatMessage.content,
          sent_at: chatMessage.sent_at,
        });

      if (error) {
        console.error("Chat database insert error:", error);
        throw new Error(error.message);
      }

      setChatMessages((previous) => {
        if (previous.some((item) => item.id === chatMessage.id)) {
          return previous;
        }

        return [...previous, chatMessage];
      });

      setChatInput("");

      if (channelRef.current) {
        const result = await channelRef.current.send({
          type: "broadcast",
          event: "chat-message",
          payload: { message: chatMessage },
        });

        if (result !== "ok") {
          console.error("Chat broadcast result:", result);
          setMessage("Message saved, but live delivery may have failed.");
        }
      }
    } catch (error) {
      console.error("Chat send error:", error);

      alert(
        error instanceof Error
          ? `Unable to send message: ${error.message}`
          : "Unable to send message."
      );
    } finally {
      setSendingMessage(false);
    }
  }

  async function saveMeetingCode() {
    if (!meeting || !isHost) {
      setSaveMessage("Only the meeting host can save the code.");
      return;
    }

    setSavingCode(true);
    setSaveMessage("");

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!authData.user) throw new Error("Please log in again.");

      const { error } = await supabase
        .from("meeting_code_saves")
        .upsert(
          {
            meeting_id: meeting.id,
            code: editorCode,
            language: editorLanguage,
            saved_by: authData.user.id,
            saved_at: new Date().toISOString(),
          },
          { onConflict: "meeting_id" }
        );

      if (error) throw error;

      setSaveMessage(
        "Code saved successfully. You can read it after the meeting ends."
      );
    } catch (error) {
      console.error("Save code error:", error);
      setSaveMessage(
        error instanceof Error ? error.message : "Unable to save code."
      );
    } finally {
      setSavingCode(false);
    }
  }

  async function toggleMeetingLock() {
    if (!meeting || !isHost || hostActionLoading) return;

    setHostActionLoading(true);
    setHostActionMessage("");

    try {
      const newLockState = !isLocked;

      const { error } = await supabase.rpc("set_meeting_lock", {
        p_meeting_id: meeting.id,
        p_is_locked: newLockState,
      });

      if (error) throw error;

      setIsLocked(newLockState);
      setHostActionMessage(
        newLockState
          ? "Meeting locked. New participants cannot join."
          : "Meeting unlocked. Participants can request to join."
      );
    } catch (error) {
      console.error("Meeting lock error:", error);
      setHostActionMessage(
        error instanceof Error ? error.message : "Unable to change meeting lock."
      );
    } finally {
      setHostActionLoading(false);
    }
  }

  async function handleJoinRequest(
    userId: string,
    decision: "admitted" | "rejected"
  ) {
    if (!meeting || !isHost || hostActionLoading) return;

    setHostActionLoading(true);
    setHostActionMessage("");

    try {
      const { error } = await supabase.rpc("respond_to_join_request", {
        p_meeting_id: meeting.id,
        p_user_id: userId,
        p_decision: decision,
      });

      if (error) throw error;

      setHostActionMessage(
        decision === "admitted"
          ? "Participant admitted successfully."
          : "Join request rejected."
      );

      await loadHostParticipants(meeting.id);
    } catch (error) {
      console.error("Join request action error:", error);
      setHostActionMessage(
        error instanceof Error ? error.message : "Unable to process request."
      );
    } finally {
      setHostActionLoading(false);
    }
  }

  async function removeParticipant(userId: string) {
    if (!meeting || !isHost || hostActionLoading) return;

    if (!window.confirm("Remove this participant from the meeting?")) return;

    setHostActionLoading(true);
    setHostActionMessage("");

    try {
      const { error } = await supabase.rpc("remove_meeting_participant", {
        p_meeting_id: meeting.id,
        p_user_id: userId,
      });

      if (error) throw error;

      setHostActionMessage("Participant removed.");
      await loadHostParticipants(meeting.id);
    } catch (error) {
      console.error("Remove participant error:", error);
      setHostActionMessage(
        error instanceof Error ? error.message : "Unable to remove participant."
      );
    } finally {
      setHostActionLoading(false);
    }
  }

  async function endMeeting() {
    if (!meeting || !isHost || hostActionLoading) return;

    if (!window.confirm("End this meeting for everyone?")) return;

    setHostActionLoading(true);
    setHostActionMessage("");

    try {
      const { error } = await supabase.rpc("end_meeting", {
        p_meeting_id: meeting.id,
      });

      if (error) throw error;

      if (channelRef.current) {
        const result = await channelRef.current.send({
          type: "broadcast",
          event: "meeting-ended",
          payload: {
            meetingId: meeting.id,
          },
        });

        if (result !== "ok") {
          console.warn("Meeting end notification result:", result);
        }
      }

      peerRef.current?.destroy();
      peerRef.current = null;

      if (channelRef.current) {
        const channel = channelRef.current;
        channelRef.current = null;
        await supabase.removeChannel(channel);
      }

      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;

      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;

      router.replace("/dashboard");
    } catch (error) {
      console.error("End meeting error:", error);
      setHostActionMessage(
        error instanceof Error ? error.message : "Unable to end meeting."
      );
      setHostActionLoading(false);
    }
  }

  function toggleCamera() {
    const track = localStreamRef.current?.getVideoTracks()[0];

    if (track) {
      track.enabled = !track.enabled;
      setCameraOn(track.enabled);
    }
  }

  function toggleMicrophone() {
    const track = localStreamRef.current?.getAudioTracks()[0];

    if (track) {
      track.enabled = !track.enabled;
      setMicOn(track.enabled);
    }
  }

  async function startScreenSharing() {
    try {
      const peer = peerRef.current;
      const localStream = localStreamRef.current;
      const cameraTrack = localStream?.getVideoTracks()[0];

      if (!peer || !localStream || !cameraTrack) {
        setMessage("Meeting connection is not ready.");
        return;
      }

      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });

      const screenTrack = screenStream.getVideoTracks()[0];

      if (!screenTrack) {
        screenStream.getTracks().forEach((track) => track.stop());
        return;
      }

      screenStreamRef.current = screenStream;
      peer.replaceTrack(cameraTrack, screenTrack, localStream);

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream;
        localVideoRef.current.play().catch(() => {});
      }

      setIsSharingScreen(true);
      setMessage("You are sharing your screen.");

      screenTrack.onended = () => {
        stopScreenSharing();
      };
    } catch (error) {
      console.error("Screen sharing error:", error);

      if (error instanceof Error && error.name === "NotAllowedError") {
        setMessage("Screen sharing permission was cancelled.");
      } else {
        setMessage("Unable to start screen sharing.");
      }
    }
  }

  async function stopScreenSharing() {
    const localStream = localStreamRef.current;
    const screenStream = screenStreamRef.current;
    const peer = peerRef.current;

    const cameraTrack = localStream?.getVideoTracks()[0];
    const screenTrack = screenStream?.getVideoTracks()[0];

    if (!screenStream) return;

    try {
      if (peer && cameraTrack && screenTrack && localStream) {
        peer.replaceTrack(screenTrack, cameraTrack, localStream);
      }

      screenStream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });

      screenStreamRef.current = null;

      if (localVideoRef.current && localStream) {
        localVideoRef.current.srcObject = localStream;
        localVideoRef.current.play().catch(() => {});
      }

      setIsSharingScreen(false);
      setMessage("Screen sharing stopped.");
    } catch (error) {
      console.error("Unable to stop screen sharing:", error);
      setMessage("Unable to restore camera video.");
    }
  }

  function enableSpeaker() {
    setSpeakerOn(true);

    const video = remoteVideoRef.current;

    if (video) {
      video.muted = false;
      video.play().catch((error) => {
        console.error("Speaker playback error:", error);
      });
    }
  }

  async function leaveMeeting() {
    peerRef.current?.destroy();
    peerRef.current = null;

    if (channelRef.current) {
      const channel = channelRef.current;
      channelRef.current = null;
      await supabase.removeChannel(channel);
    }

    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    router.push("/dashboard");
  }

  const meetingStartTimestamp = meeting
    ? new Date(meeting.started_at || meeting.created_at).getTime()
    : null;

  const elapsedTime =
    meetingStartTimestamp !== null
      ? formatDuration(
          Math.floor((clockNow - meetingStartTimestamp) / 1000)
        )
      : "00:00:00";

  return (
    <main className="min-h-screen bg-[#101114] pb-28 text-white">
      <header className="sticky top-0 z-30 border-b border-gray-800 bg-[#18191d] px-4 py-3">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-blue-400">
              MentorConnect
            </h1>
            <p className="text-sm text-gray-400">
              {meeting?.title || "Meeting Room"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-gray-800 px-3 py-2 text-xs text-gray-300">
              {connected ? "● Connected" : "○ Waiting for participant"}
            </span>

            {isHost && (
              <span className="rounded-full bg-blue-900 px-3 py-2 text-xs text-blue-200">
                Host
              </span>
            )}
          </div>
        </div>
      </header>

      {meeting && (
        <section className="mx-auto mt-4 max-w-[1500px] px-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-800 bg-green-950/40 p-4">
            <div>
              <p className="text-sm text-green-300">
                Meeting duration
              </p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-wider text-white">
                {elapsedTime}
              </p>
            </div>

            <span className="rounded-full bg-green-900 px-4 py-2 text-sm text-green-200">
              Meeting started
            </span>
          </div>
        </section>
      )}

      {isHost && meeting && (
        <section className="mx-auto mt-5 max-w-[1500px] px-4">
          <div className="rounded-xl border border-gray-700 bg-[#1b1c21] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-blue-300">
                  Invite participants
                </h2>
                <p className="text-xs text-gray-400">
                  Share the meeting code or link with your participant.
                </p>
              </div>

              <span className="text-xs text-green-400">
                Meeting invitation ready
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-xs text-gray-400">
                  Meeting Code
                </label>

                <div className="flex gap-2">
                  <div className="min-w-0 flex-1 rounded-lg bg-gray-800 px-3 py-3 font-bold tracking-widest">
                    {code}
                  </div>

                  <button
                    onClick={copyMeetingCode}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium hover:bg-blue-700"
                  >
                    Copy Code
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs text-gray-400">
                  Meeting Link
                </label>

                <div className="flex gap-2">
                  <div className="min-w-0 flex-1 truncate rounded-lg bg-gray-800 px-3 py-3 text-sm text-gray-300">
                    {typeof window !== "undefined" ? getMeetingLink() : ""}
                  </div>

                  <button
                    onClick={copyMeetingLink}
                    className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium hover:bg-green-800"
                  >
                    Copy Link
                  </button>
                </div>
              </div>
            </div>

            {shareMessage && (
              <p className="mt-3 text-sm text-green-400">{shareMessage}</p>
            )}
          </div>
        </section>
      )}

      <p className="mx-auto mt-4 max-w-[1500px] px-4 text-sm text-gray-400">
        {loading ? "Preparing your meeting..." : message}
      </p>

      <section className="mx-auto mt-4 grid max-w-[1500px] grid-cols-1 gap-4 px-4 lg:grid-cols-2">
        <div className="relative overflow-hidden rounded-xl border border-gray-700 bg-black">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="aspect-video w-full object-cover"
          />

          <div className="absolute bottom-3 left-3 rounded-md bg-black/70 px-3 py-2 text-sm">
            You {isSharingScreen ? "(Sharing screen)" : ""}
            {!micOn && <span className="ml-2 text-red-400">Mic off</span>}
          </div>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-gray-700 bg-black">
          <video
            ref={remoteVideoRef}
            autoPlay
            muted={!speakerOn}
            playsInline
            className="aspect-video w-full object-cover"
          />

          {!connected && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
              <div className="text-center">
                <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-gray-700 text-3xl">
                  MC
                </div>

                <p className="font-medium">Other participant</p>

                <p className="mt-1 text-sm text-gray-400">
                  Waiting for participant to connect...
                </p>
              </div>
            </div>
          )}

          <div className="absolute bottom-3 left-3 rounded-md bg-black/70 px-3 py-2 text-sm">
            Other participant
          </div>
        </div>
      </section>

      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-gray-700 bg-[#202127] px-3 py-4 shadow-2xl">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-3">
          <button
            onClick={toggleMicrophone}
            disabled={loading}
            className={`min-w-24 rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-50 ${
              micOn ? "bg-gray-700 hover:bg-gray-600" : "bg-red-700 hover:bg-red-800"
            }`}
          >
            {micOn ? "🎙 Mic On" : "🔇 Mic Off"}
          </button>

          <button
            onClick={toggleCamera}
            disabled={loading || isSharingScreen}
            className={`min-w-24 rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-50 ${
              cameraOn ? "bg-gray-700 hover:bg-gray-600" : "bg-red-700 hover:bg-red-800"
            }`}
          >
            {cameraOn ? "📷 Camera On" : "Camera Off"}
          </button>

          {!isSharingScreen ? (
            <button
              onClick={startScreenSharing}
              disabled={!connected || loading}
              className="rounded-xl bg-purple-700 px-4 py-3 text-sm font-medium hover:bg-purple-800 disabled:opacity-50"
            >
              Share Screen
            </button>
          ) : (
            <button
              onClick={stopScreenSharing}
              className="rounded-xl bg-orange-600 px-4 py-3 text-sm font-medium hover:bg-orange-700"
            >
              Stop Sharing
            </button>
          )}

          <button
            onClick={enableSpeaker}
            className={`rounded-xl px-4 py-3 text-sm font-medium ${
              speakerOn ? "bg-green-700" : "bg-gray-700 hover:bg-gray-600"
            }`}
          >
            {speakerOn ? "Speaker On" : "Enable Speaker"}
          </button>

          {isHost ? (
            <button
              onClick={endMeeting}
              disabled={hostActionLoading || loading || !meeting}
              className="rounded-xl bg-red-700 px-6 py-3 text-sm font-semibold hover:bg-red-800 disabled:opacity-50"
            >
              {hostActionLoading ? "Ending..." : "End Meeting for All"}
            </button>
          ) : (
            <button
              onClick={leaveMeeting}
              disabled={loading}
              className="rounded-xl bg-red-700 px-6 py-3 text-sm font-semibold hover:bg-red-800 disabled:opacity-50"
            >
              Leave Meeting
            </button>
          )}
        </div>
      </div>

      {isHost && meeting && (
        <section className="mx-auto mt-8 max-w-[1500px] px-4">
          <div className="rounded-xl border border-blue-800 bg-[#1b1c21] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-blue-300">
                  Host Controls
                </h2>
                <p className="mt-1 text-sm text-gray-400">
                  Manage meeting access and participants.
                </p>
              </div>

              <span
                className={`rounded-full px-4 py-2 text-sm ${
                  isLocked
                    ? "bg-red-900 text-red-200"
                    : "bg-green-900 text-green-200"
                }`}
              >
                {isLocked ? "Meeting Locked" : "Meeting Unlocked"}
              </span>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                onClick={toggleMeetingLock}
                disabled={hostActionLoading || loading}
                className={`rounded-lg px-5 py-3 font-medium disabled:opacity-50 ${
                  isLocked ? "bg-green-700" : "bg-orange-600"
                }`}
              >
                {isLocked ? "Unlock Meeting" : "Lock Meeting"}
              </button>

              <button
                onClick={() => loadHostParticipants(meeting.id)}
                disabled={hostActionLoading}
                className="rounded-lg bg-gray-700 px-5 py-3 font-medium disabled:opacity-50"
              >
                Refresh Requests
              </button>
            </div>

            {hostActionMessage && (
              <p className="mt-4 text-sm text-blue-200">
                {hostActionMessage}
              </p>
            )}

            <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="rounded-lg bg-gray-800 p-4">
                <h3 className="mb-3 text-lg font-semibold">
                  Pending Requests ({pendingParticipants.length})
                </h3>

                {pendingParticipants.length === 0 ? (
                  <p className="text-sm text-gray-400">
                    No pending requests.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {pendingParticipants.map((participant) => (
                      <div
                        key={participant.user_id}
                        className="rounded-lg bg-gray-700 p-3"
                      >
                        <p className="mb-3 break-all text-xs text-gray-300">
                          User ID: {participant.user_id}
                        </p>

                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() =>
                              handleJoinRequest(participant.user_id, "admitted")
                            }
                            disabled={hostActionLoading}
                            className="rounded-md bg-green-700 px-4 py-2 text-sm disabled:opacity-50"
                          >
                            Admit
                          </button>

                          <button
                            onClick={() =>
                              handleJoinRequest(participant.user_id, "rejected")
                            }
                            disabled={hostActionLoading}
                            className="rounded-md bg-red-700 px-4 py-2 text-sm disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-gray-800 p-4">
                <h3 className="mb-3 text-lg font-semibold">
                  Admitted Participants ({admittedParticipants.length})
                </h3>

                {admittedParticipants.length === 0 ? (
                  <p className="text-sm text-gray-400">
                    No admitted participants yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {admittedParticipants.map((participant) => (
                      <div
                        key={participant.user_id}
                        className="rounded-lg bg-gray-700 p-3"
                      >
                        <p className="mb-3 break-all text-xs text-gray-300">
                          User ID: {participant.user_id}
                        </p>

                        {participant.user_id !== currentUserId && (
                          <button
                            onClick={() => removeParticipant(participant.user_id)}
                            disabled={hostActionLoading}
                            className="rounded-md bg-red-700 px-4 py-2 text-sm disabled:opacity-50"
                          >
                            Remove Participant
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="mx-auto mb-8 mt-10 max-w-[1500px] px-4">
        <div className="mb-3">
          <h2 className="text-xl font-bold text-blue-300">
            Collaborative Code Editor
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Write code together during your mentorship session.
          </p>
        </div>

        <CodeEditor
          code={editorCode}
          language={editorLanguage}
          onCodeChange={handleEditorCodeChange}
          onLanguageChange={handleLanguageChange}
          output={sharedOutput}
          outputError={sharedOutputError}
          onOutputChange={handleSharedOutput}
          onCursorChange={handleCursorChange}
          remoteCursor={remoteCursor}
        />

        {isHost && (
          <div className="mt-4">
            <button
              onClick={saveMeetingCode}
              disabled={savingCode || loading}
              className="rounded-lg bg-emerald-600 px-5 py-3 font-medium text-white disabled:opacity-50"
            >
              {savingCode ? "Saving..." : "Save Code"}
            </button>

            {saveMessage && (
              <p className="mt-2 text-sm text-gray-300">{saveMessage}</p>
            )}
          </div>
        )}
      </section>

      <section className="mx-auto mb-12 max-w-[1500px] px-4">
        <div className="overflow-hidden rounded-xl border border-gray-700 bg-[#1b1c21]">
          <div className="border-b border-gray-700 p-4">
            <h2 className="text-xl font-semibold text-blue-300">
              Session Chat
            </h2>
            <p className="mt-1 text-sm text-gray-400">
              Messages are saved for this meeting.
            </p>
          </div>

          <div className="h-80 space-y-3 overflow-y-auto p-4">
            {chatMessages.length === 0 && (
              <p className="mt-20 text-center text-gray-500">
                No messages yet. Start the conversation!
              </p>
            )}

            {chatMessages.map((chat) => (
              <div
                key={chat.id}
                className={`flex ${
                  chat.sender_id === currentUserId
                    ? "justify-end"
                    : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 ${
                    chat.sender_id === currentUserId
                      ? "bg-blue-700"
                      : "bg-gray-700"
                  }`}
                >
                  <p className="mb-1 text-xs font-semibold text-blue-200">
                    {chat.sender_name || "Participant"}
                    {chat.sender_id === currentUserId ? " (You)" : ""}
                  </p>

                  <p className="break-words whitespace-pre-wrap text-sm">
                    {chat.content}
                  </p>

                  <p className="mt-2 text-right text-xs text-gray-300">
                    {new Date(chat.sent_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
            ))}

            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={sendChatMessage}
            className="flex gap-2 border-t border-gray-700 p-4"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              placeholder="Type your message..."
              disabled={loading || sendingMessage}
              className="min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-800 px-4 py-3 text-white outline-none focus:border-blue-500"
            />

            <button
              type="submit"
              disabled={loading || sendingMessage || !chatInput.trim()}
              className="rounded-lg bg-blue-600 px-6 py-3 font-medium disabled:opacity-50"
            >
              {sendingMessage ? "Sending..." : "Send"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
