"""Render a short Juniper & Ember / CateringMS video from the supplied reference."""

from __future__ import annotations

import asyncio
import re
import subprocess
import tempfile
import textwrap
import wave
from pathlib import Path

import edge_tts
import imageio_ffmpeg


OUT = Path(__file__).resolve().parent
SOURCE = Path(r"C:\Users\raj\OneDrive\Desktop\1.mp4")
LOGO = Path(__file__).resolve().parents[2] / "public" / "cateringms-full-logo.png"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
VOICE = "en-ZA-LeahNeural"
RATE = "-5%"
GAP_SECONDS = 0.30

SCENES = [
    (0.0, 8.0, "Behind every smooth event is a team keeping many details in step."),
    (10.0, 9.0, "A fictional Juniper and Ember Catering booking, from enquiry to event day."),
    (22.0, 8.0, "The enquiry brings together the client, event date, guest count and the next follow-up."),
    (30.0, 10.0, "From there, the team can shape a clear quote around the event and the menu."),
    (39.0, 8.0, "When the client accepts, the booking moves forward as an order with its details intact."),
    (47.0, 8.0, "Invoices show the deposit and balance beside the booking, so payment status stays clear."),
    (55.0, 9.0, "Client replies stay in context, and configured email follow-ups keep communication moving."),
    (70.0, 9.0, "The kitchen sees its schedule and prep work in one place."),
    (79.0, 9.0, "The dispatch view helps drivers see the deliveries assigned to their route."),
    (87.0, 8.0, "Kitchen, delivery and cleaning teams each have a view shaped around their work."),
    (95.0, 11.4, "Catering M S. Less admin. More catering. Book a demo at cateringms.com."),
]


def run(args: list[str], *, cwd: Path = OUT) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(args, cwd=cwd, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(
            f"Command failed ({result.returncode}): {' '.join(args)}\n"
            f"STDOUT:\n{result.stdout}\nSTDERR:\n{result.stderr}"
        )
    return result


def mp3_duration(path: Path) -> float:
    result = subprocess.run(
        [FFMPEG, "-hide_banner", "-i", str(path), "-f", "null", "NUL"],
        cwd=OUT,
        text=True,
        capture_output=True,
    )
    match = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", result.stderr)
    if not match:
        raise RuntimeError(f"Could not read audio duration from {path}: {result.stderr}")
    hours, minutes, seconds = match.groups()
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


async def synthesize_chunks(work_dir: Path) -> list[Path]:
    audio_paths: list[Path] = []
    for index, (_, _, sentence) in enumerate(SCENES, start=1):
        path = work_dir / f"voice-{index:02d}.mp3"
        communicate = edge_tts.Communicate(sentence, VOICE, rate=RATE)
        await communicate.save(str(path))
        audio_paths.append(path)
    return audio_paths


def timestamp_srt(seconds: float) -> str:
    millis = round(seconds * 1000)
    hours, millis = divmod(millis, 3_600_000)
    minutes, millis = divmod(millis, 60_000)
    secs, millis = divmod(millis, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


def timestamp_ass(seconds: float) -> str:
    centis = round(seconds * 100)
    hours, centis = divmod(centis, 360_000)
    minutes, centis = divmod(centis, 6_000)
    secs, centis = divmod(centis, 100)
    return f"{hours}:{minutes:02}:{secs:02}.{centis:02}"


def write_captions(durations: list[float]) -> float:
    srt_blocks: list[str] = []
    ass_events: list[str] = []
    cursor = 0.0
    for index, ((_, _, sentence), duration) in enumerate(zip(SCENES, durations), start=1):
        end = cursor + duration
        wrapped = textwrap.wrap(sentence, width=54, break_long_words=False, break_on_hyphens=False)
        srt_text = "\n".join(wrapped)
        ass_text = r"\N".join(wrapped).replace("{", r"\{").replace("}", r"\}")
        srt_blocks.append(
            f"{index}\n{timestamp_srt(cursor)} --> {timestamp_srt(end)}\n{srt_text}\n"
        )
        ass_events.append(
            f"Dialogue: 0,{timestamp_ass(cursor)},{timestamp_ass(end)},Default,,0,0,0,,{ass_text}"
        )
        cursor = end + GAP_SECONDS

    (OUT / "captions.srt").write_text("\n".join(srt_blocks), encoding="utf-8")
    ass_header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,38,&H00FFFFFF,&H000000FF,&H0013191A,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,330,50,34,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    (OUT / "captions.ass").write_text(ass_header + "\n".join(ass_events) + "\n", encoding="utf-8")
    return cursor - GAP_SECONDS


def make_pcm_voiceover(mp3_paths: list[Path], work_dir: Path) -> tuple[list[float], float]:
    wav_paths: list[Path] = []
    for index, path in enumerate(mp3_paths, start=1):
        wav_path = work_dir / f"voice-{index:02d}.wav"
        run(
            [
                FFMPEG,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(path),
                "-ac",
                "2",
                "-ar",
                "48000",
                "-c:a",
                "pcm_s16le",
                str(wav_path),
            ]
        )
        wav_paths.append(wav_path)

    durations: list[float] = []
    with wave.open(str(wav_paths[0]), "rb") as first:
        params = first.getparams()
        sample_width = first.getsampwidth()
        frame_rate = first.getframerate()
        channels = first.getnchannels()

    output_path = OUT / "voiceover.wav"
    silence = b"\x00" * round(frame_rate * GAP_SECONDS) * channels * sample_width
    with wave.open(str(output_path), "wb") as output:
        output.setnchannels(channels)
        output.setsampwidth(sample_width)
        output.setframerate(frame_rate)
        for index, wav_path in enumerate(wav_paths):
            with wave.open(str(wav_path), "rb") as clip:
                clip_frames = clip.readframes(clip.getnframes())
                duration = clip.getnframes() / frame_rate
            durations.append(duration)
            output.writeframes(clip_frames)
            if index + 1 < len(wav_paths):
                output.writeframes(silence)

    total = sum(durations) + GAP_SECONDS * (len(durations) - 1)
    return durations, total


def render_video(total_duration: float, scene_durations: list[float]) -> None:
    filters: list[str] = []
    video_labels: list[str] = []
    for index, ((source_start, source_available, _), duration) in enumerate(zip(SCENES, scene_durations)):
        if duration > source_available:
            raise RuntimeError(
                f"Voice line {index + 1} needs {duration:.2f}s, but its source shot has "
                f"only {source_available:.2f}s. Shorten the line or select a longer source range."
            )
        label = f"shot{index}"
        filters.append(
            f"[0:v]trim=start={source_start:.3f}:duration={duration:.3f},"
            f"setpts=PTS-STARTPTS,fps=30,setsar=1[{label}]"
        )
        video_labels.append(f"[{label}]")

    filters.append(
        f"{''.join(video_labels)}concat=n={len(video_labels)}:v=1:a=0[joined]"
    )
    # Replace the reference badge with the exact supplied full CateringMS logo lockup.
    # The alpha-threshold bounds crop its transparent padding only inside the video graph.
    filters.append(
        "[2:v]crop=1460:339:107:318,scale=268:-1:flags=lanczos,format=rgba[brandlogo]"
    )
    filters.append(
        "[joined]drawbox=x=0:y=974:w=1920:h=106:color=black@1.0:t=fill,"
        "drawbox=x=8:y=987:w=284:h=78:color=white@1.0:t=fill[backplate]"
    )
    filters.append(
        "[backplate][brandlogo]overlay=x=16:y=995:format=auto[branded]"
    )
    filters.append(
        "[branded]ass=captions.ass,"
        "fade=t=in:st=0:d=0.35,"
        f"fade=t=out:st={max(0, total_duration - 0.45):.3f}:d=0.45,"
        "format=yuv420p[vout]"
    )
    filter_script = OUT / "video-filters.txt"
    filter_script.write_text(";\n".join(filters), encoding="utf-8")

    run(
        [
            FFMPEG,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(SOURCE),
            "-i",
            str(OUT / "voiceover.wav"),
            "-loop",
            "1",
            "-framerate",
            "30",
            "-i",
            str(LOGO),
            "-filter_complex_script",
            str(filter_script),
            "-map",
            "[vout]",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-movflags",
            "+faststart",
            "-shortest",
            str(OUT / "Juniper-Ember-Catering-Workflow.mp4"),
        ]
    )
    filter_script.unlink(missing_ok=True)


async def main() -> None:
    if not SOURCE.is_file():
        raise FileNotFoundError(f"Reference video not found: {SOURCE}")
    if not LOGO.is_file():
        raise FileNotFoundError(f"CateringMS logo not found: {LOGO}")

    narration = "\n\n".join(sentence for _, _, sentence in SCENES) + "\n"
    (OUT / "narration.txt").write_text(narration, encoding="utf-8")

    with tempfile.TemporaryDirectory(prefix="video-build-", dir=OUT) as temp:
        work_dir = Path(temp)
        mp3_chunks = await synthesize_chunks(work_dir)
        durations, total_duration = make_pcm_voiceover(mp3_chunks, work_dir)
        scene_durations = [duration + GAP_SECONDS for duration in durations[:-1]] + [durations[-1]]
        captions_duration = write_captions(durations)
        if abs(total_duration - captions_duration) > 0.03:
            raise RuntimeError("Narration and caption timing do not match.")

        run(
            [
                FFMPEG,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(OUT / "voiceover.wav"),
                "-codec:a",
                "libmp3lame",
                "-b:a",
                "192k",
                str(OUT / "voiceover.mp3"),
            ]
        )
        render_video(total_duration, scene_durations)

    print(f"Rendered {OUT / 'Juniper-Ember-Catering-Workflow.mp4'}")
    print(f"Voiceover duration: {total_duration:.2f}s; voice: {VOICE}")


if __name__ == "__main__":
    asyncio.run(main())
