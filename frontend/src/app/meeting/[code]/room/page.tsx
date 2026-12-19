
"use client";

import { useEffect, useRef, useState } from "react";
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
};

const DEFAULT_CODE =
  "// Welcome to MentorConnect!\n// Start writing your code here.\n";

export default function MeetingRoom() {
  const params = useParams();
  const router = useRouter();
  const code = params.code as string;

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const peerRef = useRef<Instance | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const startedRef = useRef(false);
  const pendingSignalsRef = useRef<SignalData[]>([]);

  const yDocRef = useRef<Y.Doc | null>(null);
  const yTextRef = useRef<Y.Text | null>(null);
  const ySettingsRef = useRef<Y.Map<string> | null>(null);

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);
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

  useEffect(() => {
    let mounted = true;
    let yDoc: Y.Doc | null = null;

    async function startMeeting() {
      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          router.push("/login");
          return;
        }

        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (!sessionData.session) {
          throw new Error("Your login session has expired. Please log in again.");
        }

        await supabase.realtime.setAuth(
          sessionData.session.access_token
        );

        const { data: meetingData, error: meetingError } =
          await supabase
            .from("meetings")
            .select("id, title, host_id, status")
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
            .eq("user_id", authData.user.id)
            .maybeSingle();

        if (participantError) throw participantError;

        const isHost = meetingData.host_id === authData.user.id;

        if (!isHost && participant?.participant_status !== "admitted") {
          throw new Error("You have not been admitted to this meeting.");
        }

        if (!mounted) return;

        setMeeting(meetingData);

        // Create the shared Yjs document.
        yDoc = new Y.Doc();

        const sharedText = yDoc.getText("meeting-code");
        const sharedSettings = yDoc.getMap<string>("meeting-settings");

        yDocRef.current = yDoc;
        yTextRef.current = sharedText;
        ySettingsRef.current = sharedSettings;

        // The host initializes the editor's default content.
        if (isHost) {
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
              presence: {
                key: authData.user.id,
              },
              broadcast: {
                self: false,
              },
            },
          }
        );

        channelRef.current = channel;

        // Broadcast Yjs document updates to other participants.
        yDoc.on("update", (update: Uint8Array, origin: unknown) => {
          if (origin === "remote" || !mounted) return;

          channel.send({
            type: "broadcast",
            event: "yjs-update",
            payload: {
              update: Array.from(update),
            },
          }).catch((error) => {
            console.error("Unable to broadcast editor update:", error);
          });
        });

        // Update React state whenever the shared document changes.
        yDoc.on("update", () => {
          if (!mounted) return;

          setEditorCode(sharedText.toString());

          const language = sharedSettings.get("language");

          if (language === "javascript" || language === "python") {
            setEditorLanguage(language);
          }
        });

        // Receive shared document updates.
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

        // A participant requests the current document state.
        channel.on("broadcast", { event: "yjs-sync-request" }, async ({ payload }) => {
          if (!mounted || payload?.userId === authData.user.id) return;

          try {
            const state = Y.encodeStateAsUpdate(yDoc!);

            await channel.send({
              type: "broadcast",
              event: "yjs-sync-response",
              payload: {
                userId: authData.user.id,
                update: Array.from(state),
              },
            });
          } catch (error) {
            console.error("Unable to send editor state:", error);
          }
        });

        // Receive the current document state from another participant.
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

          // Request the latest shared editor state.
          channel.send({
            type: "broadcast",
            event: "yjs-sync-request",
            payload: { userId: authData.user.id },
          }).catch((error) => {
            console.error("Editor sync request failed:", error);
          });

          if (userCount >= 2 && !startedRef.current) {
            startedRef.current = true;

            setMessage("Connecting video and audio...");

            const peer = new Peer({
              initiator: isHost,
              trickle: false,
              stream,
              config: {
                iceServers: [
                  {
                    urls: "stun:stun.l.google.com:19302",
                  },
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
              console.log("Remote media stream received.");

              if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = remoteStream;

                remoteVideoRef.current.play().catch((error) => {
                  console.log("Enable speaker to play remote audio:", error);
                });
              }
            });

            peer.on("connect", () => {
              console.log("WebRTC connected.");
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
              console.log("Meeting channel connected successfully!");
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
          user_id: authData.user.id,
          joined_at: new Date().toISOString(),
        });

        // Ask for the current editor state after joining.
        await channel.send({
          type: "broadcast",
          event: "yjs-sync-request",
          payload: { userId: authData.user.id },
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

      console.log("Screen sharing started.");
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
      console.log("Screen sharing stopped.");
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
      await supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    router.push("/dashboard");
  }

  return (
    <main className="min-h-screen bg-gray-950 text-white p-4">
      <header className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-blue-400">
          MentorConnect
        </h1>

        <span className="text-sm text-gray-300">
          {meeting?.title || "Meeting Room"}
        </span>
      </header>

      <p className="text-center mb-4 text-gray-300">
        {loading ? "Preparing your meeting..." : message}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-6xl mx-auto">
        <div className="bg-gray-800 rounded-xl overflow-hidden">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full aspect-video object-cover"
          />
          <p className="p-3 text-sm">
            You {isSharingScreen ? "(Sharing screen)" : ""}
          </p>
        </div>

        <div className="bg-gray-800 rounded-xl overflow-hidden">
          <video
            ref={remoteVideoRef}
            autoPlay
            muted={!speakerOn}
            playsInline
            className="w-full aspect-video object-cover"
          />
          <p className="p-3 text-sm">Other participant</p>
        </div>
      </div>

      <div className="flex justify-center gap-4 mt-8 flex-wrap">
        <button
          onClick={toggleCamera}
          disabled={loading || isSharingScreen}
          className="px-6 py-3 rounded-lg bg-blue-600 disabled:opacity-50"
        >
          {cameraOn ? "Camera ON" : "Camera OFF"}
        </button>

        <button
          onClick={toggleMicrophone}
          disabled={loading}
          className="px-6 py-3 rounded-lg bg-blue-600 disabled:opacity-50"
        >
          {micOn ? "Mic ON" : "Mic OFF"}
        </button>

        {!isSharingScreen ? (
          <button
            onClick={startScreenSharing}
            disabled={!connected || loading}
            className="px-6 py-3 rounded-lg bg-purple-600 disabled:opacity-50"
          >
            Share Screen
          </button>
        ) : (
          <button
            onClick={stopScreenSharing}
            className="px-6 py-3 rounded-lg bg-orange-600"
          >
            Stop Sharing
          </button>
        )}

        <button
          onClick={enableSpeaker}
          className="px-6 py-3 rounded-lg bg-green-600"
        >
          Enable Speaker
        </button>

        <button
          onClick={leaveMeeting}
          className="px-6 py-3 rounded-lg bg-red-600"
        >
          Leave Meeting
        </button>
      </div>

      <p className="text-center mt-6 text-sm text-gray-400">
        {connected ? "Live connection active" : "Waiting for connection"}
      </p>

      <section className="max-w-6xl mx-auto mt-10 mb-8">
        <CodeEditor
          code={editorCode}
          language={editorLanguage}
          onCodeChange={handleEditorCodeChange}
          onLanguageChange={handleLanguageChange}
        />
      </section>
    </main>
  );
}
