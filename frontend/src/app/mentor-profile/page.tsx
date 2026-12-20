
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function MentorProfilePage() {
  const router = useRouter();

  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [skills, setSkills] = useState("");
  const [experience, setExperience] = useState("0");
  const [hourlyRate, setHourlyRate] = useState("0");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function loadProfile() {
      const { data: authData } = await supabase.auth.getUser();

      if (!authData.user) {
        router.push("/login");
        return;
      }

      const { data: userProfile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .single();

      if (userProfile?.role !== "mentor") {
        router.push("/dashboard");
        return;
      }

      const { data: mentorProfile } = await supabase
        .from("mentor_profiles")
        .select("*")
        .eq("id", authData.user.id)
        .maybeSingle();

      if (mentorProfile) {
        setHeadline(mentorProfile.headline || "");
        setBio(mentorProfile.bio || "");
        setSkills((mentorProfile.skills || []).join(", "));
        setExperience(String(mentorProfile.experience_years ?? 0));
        setHourlyRate(String(mentorProfile.hourly_rate ?? 0));
      }

      setLoading(false);
    }

    loadProfile();
  }, [router]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage("");
    setSaving(true);

    const { data: authData } = await supabase.auth.getUser();

    if (!authData.user) {
      router.push("/login");
      return;
    }

    const skillList = skills
      .split(",")
      .map((skill) => skill.trim())
      .filter(Boolean);

    const { error } = await supabase
      .from("mentor_profiles")
      .upsert({
        id: authData.user.id,
        headline,
        bio,
        skills: skillList,
        experience_years: Number(experience),
        hourly_rate: Number(hourlyRate),
        updated_at: new Date().toISOString(),
      });

    setSaving(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    setMessage("Mentor profile saved successfully!");
  }

  if (loading) {
    return <main className="p-10">Loading profile...</main>;
  }

  return (
    <main className="min-h-screen bg-gray-100 px-6 py-10">
      <div className="mx-auto max-w-2xl rounded-xl bg-white p-8 shadow-lg">
        <h1 className="mb-2 text-3xl font-bold text-blue-600">
          MentorConnect
        </h1>

        <h2 className="mb-2 text-2xl font-bold text-gray-900">
          Create Your Mentor Profile
        </h2>

        <p className="mb-8 text-gray-600">
          Share your experience and skills with students.
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="mb-2 block font-semibold text-gray-800">
              Professional Headline
            </label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Example: Full Stack Developer"
              required
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <div>
            <label className="mb-2 block font-semibold text-gray-800">
              About You
            </label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Describe your experience and how you can help students..."
              required
              rows={5}
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <div>
            <label className="mb-2 block font-semibold text-gray-800">
              Skills
            </label>
            <input
              type="text"
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              placeholder="JavaScript, React, Node.js"
              required
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
            <p className="mt-1 text-sm text-gray-500">
              Separate skills with commas.
            </p>
          </div>

          <div>
            <label className="mb-2 block font-semibold text-gray-800">
              Years of Experience
            </label>
            <input
              type="number"
              min="0"
              value={experience}
              onChange={(e) => setExperience(e.target.value)}
              required
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <div>
            <label className="mb-2 block font-semibold text-gray-800">
              Hourly Rate (₹)
            </label>
            <input
              type="number"
              min="0"
              value={hourlyRate}
              onChange={(e) => setHourlyRate(e.target.value)}
              required
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-blue-600 p-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Mentor Profile"}
          </button>
        </form>

        {message && (
          <p className="mt-5 text-center text-sm text-gray-700">
            {message}
          </p>
        )}

        <button
          onClick={() => router.push("/dashboard")}
          className="mt-4 w-full rounded-lg border border-gray-300 p-3 font-semibold text-gray-700 hover:bg-gray-50"
        >
          Back to Dashboard
        </button>
      </div>
    </main>
  );
}
