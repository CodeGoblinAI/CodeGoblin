"""Turn the raw demo .webm into a captioned MP4: find the magenta sync mark, trim after it, add a caption bar."""
import glob, json, os, shutil, subprocess, sys

raw_dir, final = sys.argv[1], sys.argv[2]
meta = json.load(open(os.path.join(raw_dir, "captions.json"), encoding="utf-8"))
# The recorded page's own video when the script names it (a second tab records one too), else the newest.
webm = os.path.abspath(meta.get("video") or max(glob.glob(os.path.join(raw_dir, "*.webm")), key=os.path.getmtime))
W, H, BAR, FPS = 1280, 800, 56, 30

# 1. The first magenta frame (centre pixel), from the first 30 s at a fixed frame rate.
px = subprocess.run(["ffmpeg", "-v", "error", "-i", webm, "-t", "30", "-vf", f"fps={FPS},crop=16:16:{W//2-8}:{H//2-8},scale=1:1",
                     "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
mark = next(i for i in range(0, len(px) // 3) if px[3*i] > 200 and px[3*i+1] < 70 and px[3*i+2] > 200)
f0 = mark / FPS
start = f0 + 0.6
at = lambda t: f0 + (t - meta["t0"]) / 1000 - start
dur = at(meta["end"]) - 0.3
print(f"mark at {f0:.2f}s, video {dur:.1f}s")

# 2. Captions, one text file each (no escaping), drawn in a bar under the app.
work = os.path.join(raw_dir, "post")
os.makedirs(work, exist_ok=True)
shutil.copy(r"C:\Windows\Fonts\seguisb.ttf", os.path.join(work, "font.ttf"))
caps = meta["caps"]
parts = [f"[0:v]fps={FPS},pad={W}:{H+BAR}:0:0:color=0x14161b,drawbox=x=0:y={H}:w={W}:h=1:color=0x2c3038:t=fill"]
for i, c in enumerate(caps):
    if not c["text"]:
        continue
    a = max(0.0, at(c["t"]))
    b = at(caps[i+1]["t"]) if i + 1 < len(caps) else dur
    name = f"c{i:02d}.txt"
    open(os.path.join(work, name), "w", encoding="utf-8").write(c["text"])
    parts.append(f"drawtext=fontfile=font.ttf:textfile={name}:fontsize=22:fontcolor=0xe9ebef:x=(w-text_w)/2:y={H}+({BAR}-text_h)/2-2:enable='between(t,{a:.3f},{b:.3f})'")
graph = ",".join(parts) + ",format=yuv420p[v]"
open(os.path.join(work, "graph.txt"), "w", encoding="utf-8").write(graph)

subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-i", webm, "-t", f"{dur:.3f}", "-/filter_complex", "graph.txt",
                "-map", "[v]", "-c:v", "h264_nvenc", "-preset", "p6", "-cq", "20", "-r", str(FPS), "-movflags", "+faststart", "-an",
                os.path.abspath(final)], cwd=work, check=True)
print("wrote", final, os.path.getsize(final) // 1024, "KB")
