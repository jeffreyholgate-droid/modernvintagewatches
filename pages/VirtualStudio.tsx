import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { fetchAllItems, studioRequest, studioRender, studioSavedPhoto } from "../lib/api";
import type { AppStateItem } from "../lib/store";
import { oakPhotoPath, oakSourceUrl, watchPhotoUrls } from "../lib/watch-photos";
import {
  defaultRecipe,
  matchesPhotographSettings,
  parseRecipe,
  studioPresets,
  sourceNeedsReview,
  type StudioRecipe,
  type StudioPrepared,
  type StudioSource,
  type PhotographStyle,
  type QuarterTurns,
} from "../lib/virtual-studio";
import StudioMaskEditor from "./StudioMaskEditor";
import "./virtual-studio.css";
type Rendered = { imageDataUrl: string; manifest: Record<string, any> };
type Exported = Rendered & { webUrl?: string };
type StudioMode = "photograph" | "manual";
type StudioConfig = { aiConfigured: boolean; fixedLeather?: boolean; fixedSquare?: boolean; espressoReleaseReady?: boolean };

function isFixedBackdrop(manifest: Rendered["manifest"]) {
  return manifest.model === "mvw-leather-v1" || manifest.model === "mvw-leather-v2" || manifest.operatorStaged === true;
}

function isSquareProof(manifest: Rendered["manifest"]) {
  return manifest.stylePreset === "espresso-leather" && manifest.width > 0 && manifest.width === manifest.height;
}

const errors: Record<string, string> = {
  AI_NOT_CONFIGURED:
    "OpenAI is unavailable. Try a transparent PNG, draw a mask or import one.",
  AI_CREDITS_DEPLETED:
    "The OpenAI API project has no available quota or credits. Check its API billing, or import a mask to continue.",
  AI_ACCESS_DENIED:
    "OpenAI rejected API access. Check the server key and the project's model access.",
  AI_MODEL_UNAVAILABLE:
    "The configured OpenAI model is unavailable to this API project.",
  AI_RATE_LIMITED:
    "OpenAI is temporarily rate limiting requests. Wait a moment before trying again.",
  AI_TIMEOUT:
    "OpenAI preparation timed out. No automatic retry was made. Try again or import a mask.",
  AI_SERVICE_UNAVAILABLE:
    "OpenAI could not complete this request. Try again later or import a mask.",
  AI_RESPONSE_INVALID:
    "OpenAI returned an incomplete result. Try again or import a mask.",
  AI_RESPONSE_REFUSED:
    "OpenAI did not process this photograph. Use a manual mask or another source photograph.",
  SOURCE_TOO_SMALL_FOR_HERO:
    "The watch is too small in this source for a detailed studio photograph. Choose a closer or higher-resolution view.",
  PHOTOGRAPH_REQUIRES_OPAQUE_SOURCE:
    "Use the original photograph with its surroundings for this mode. Transparent cutouts work with manual plates.",
  PHOTOGRAPH_GEOMETRY_MISMATCH:
    "The generated scene changed the framing, so it was rejected. No automatic retry was made.",
  PHOTOGRAPH_PRESERVATION_FAILED:
    "The watch preservation check failed. This scene cannot be exported.",
  SCENE_SOURCE_TOO_SMALL:
    "Choose a higher-resolution photograph with the complete watch clearly visible.",
  AI_SCENE_INVALID:
    "The scene could not be verified. No export was accepted. Try another source or use manual plates.",
  AI_SCENE_NEEDS_REVIEW:
    "The generated scene did not align reliably with the original watch. Try another source photograph.",
  AI_SCENE_ALIGNMENT:
    "The scene did not align with the original watch. Choose a clearer source photograph and try again.",
  AI_SCENE_OUTPUT_INVALID:
    "The scene response was incomplete. No automatic retry was made.",
  AI_MASK_NEEDS_REVIEW:
    "The AI could not make a reliable watch mask. Draw or import a mask instead.",
  INVALID_SEGMENTATION_GUIDANCE:
    "The watch outline was unclear. Draw a mask or try another source photograph.",
  SEGMENTATION_FAILED:
    "Edge isolation could not complete. Draw a mask or try another source photograph.",
  AI_MASK_INVALID:
    "The AI mask was invalid. Please use a transparent PNG or refine the mask.",
  AI_ANALYSIS_INVALID:
    "The AI assessment was incomplete. Retry or use a manual mask.",
  STUDIO_PROCESSING_FAILED:
    "The image service could not complete this request. Retry, or import a mask to continue.",
  MASK_NEEDS_REVIEW:
    "The mask must keep the watch and remove the surrounding background.",
  WATCH_OUTSIDE_FRAME:
    "The watch extends outside the frame. Reduce its scale or move it towards the centre.",
  IMAGE_TOO_LARGE: "Use a source image smaller than 3 MB.",
  EXPORT_TOO_LARGE: "Choose a smaller output size, then render again.",
  SOURCE_CHANGED: "The source has changed. Prepare the photograph again.",
  LISTING_CHANGED: "Another review or source refresh changed this listing. Reopen it and check the latest photographs.",
  STUDIO_REVIEW_EXPIRED: "This review link has expired. Reopen the private proof or create a new one to save it to the listing.",
  STUDIO_STORAGE_UNAVAILABLE: "Studio storage is unavailable. Try saving your approved photograph again.",
  INVALID_STUDIO_LISTING: "This listing is no longer eligible for an espresso cover.",
  ESPRESSO_PROOF_UNAVAILABLE: "This private proof could not be opened. Choose a listing photograph to continue.",
  WEBP_EXPORT_FAILED: "This browser could not create the WebP. Try exporting again in Chrome.",
  INVALID_STUDIO_SESSION: "Choose a valid MVW studio session JSON file.",
  IMAGE_HOST_NOT_ALLOWED:
    "This image host is not configured. Download the source and use Upload photograph.",
};
function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
function jsonDownload(value: unknown, name: string) {
  const u = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  download(u, name);
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function readFile(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(f);
  });
}

async function webCover(master: string, height: 800 | 1000): Promise<string> {
  const image = new Image();
  image.src = master;
  await image.decode();
  if (image.naturalWidth * height !== image.naturalHeight * 800) throw new Error("AI_SCENE_INVALID");
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("WEBP_EXPORT_FAILED");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const webp = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .88));
  if (!webp || webp.type !== "image/webp") throw new Error("WEBP_EXPORT_FAILED");
  return URL.createObjectURL(webp);
}
export default function VirtualStudio() {
  const [params] = useSearchParams(),
    [items, setItems] = useState<AppStateItem[]>([]),
    [itemId, setItemId] = useState(params.get("item") || "");
  const [source, setSource] = useState<StudioSource | null>(null),
    [sourceName, setSourceName] = useState(""),
    [prepared, setPrepared] = useState<StudioPrepared | null>(null),
    [recipe, setRecipe] = useState<StudioRecipe>({ ...defaultRecipe });
  const [rendered, setRendered] = useState<Rendered | null>(null),
    [renderKey, setRenderKey] = useState(""),
    [mode, setMode] = useState<StudioMode>("photograph"),
    [style, setStyle] = useState<PhotographStyle>("espresso-leather"),
    [useOpenAIBackdrop, setUseOpenAIBackdrop] = useState(false),
    [square, setSquare] = useState(false),
    [turns, setTurns] = useState<QuarterTurns>(0),
    [photographResult, setPhotographResult] = useState<Rendered | null>(null),
    [listingPhoto, setListingPhoto] = useState<{ itemId: string; url: string } | null>(null),
    [photoProof, setPhotoProof] = useState<string | undefined>(),
    [previewApproval, setPreviewApproval] = useState(""),
    [espressoApproved, setEspressoApproved] = useState(false),
    [operatorProofHash, setOperatorProofHash] = useState(""),
    [savedPreview, setSavedPreview] = useState(""),
    [savedNotice, setSavedNotice] = useState(""),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [editing, setEditing] = useState(false),
    [compare, setCompare] = useState(false),
    [exportReady, setExportReady] = useState<Exported | null>(null),
    [config, setConfig] = useState<StudioConfig | null>(null);
  const sourceUrl = source
      ? "url" in source
        ? source.url
        : source.dataUrl
      : "",
    item = items.find((i) => i.id === itemId),
    photos = watchPhotoUrls(item?.imageUrls),
    savedOak = item?.oakPhotoReview?.find(photo => photo.url === listingPhoto?.url)?.oak,
    pendingPhoto = photos.findIndex(url => !item?.oakPhotoReview?.some(photo => photo.url === url));
  const espresso = mode === "photograph" && style === "espresso-leather",
    fixedLeather = espresso && !useOpenAIBackdrop,
    fixedSquare = fixedLeather && square,
    webHeight = fixedSquare ? 800 : 1000,
    qualityHold = photographResult?.manifest.qualityHold === true,
    controlsDisabled = !!busy || qualityHold,
    // Older servers ignore backgroundMode and could charge for a fixed proof.
    canPhotograph = fixedLeather
      ? config?.fixedLeather === true && (!fixedSquare || config.fixedSquare === true)
      : config?.aiConfigured === true,
    listingStorageUnavailable = espresso && config?.espressoReleaseReady === false,
    styleName = style === "espresso-leather" ? "Espresso leather" : "Oak Study",
    activeResult = mode === "photograph" ? photographResult : rendered,
    current = !qualityHold && (mode === "photograph"
        ? !!photographResult &&
          photographResult.manifest.sourceSha256 ===
            prepared?.analysis.sourceSha256 &&
          photographResult.manifest.maskSha256 === prepared?.analysis.maskSha256 &&
          isFixedBackdrop(photographResult.manifest) === fixedLeather &&
          isSquareProof(photographResult.manifest) === fixedSquare &&
          matchesPhotographSettings(photographResult.manifest, style, turns)
        : !!rendered && renderKey === JSON.stringify(recipe)),
    exportName =
      mode === "photograph"
        ? espresso ? "MVW-Espresso-Leather" : "MVW-Oak-Study-photograph"
        : "MVW-" + recipe.preset,
    preset = studioPresets.find((p) => p.id === recipe.preset)!;
  useEffect(() => {
    const url = exportReady?.webUrl;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [exportReady]);
  const queryItem = params.get("item"), queryPhoto = params.get("photo"), queryProof = params.get("espressoProof") === "1";
  useEffect(() => {
    let cancelled = false;
    if (queryItem) {
      choose(null);
      setItemId(queryItem);
    }
    studioRequest<StudioConfig>("GET")
      .then((result) => { if (!cancelled) setConfig(result); })
      .catch(() => { if (!cancelled) setConfig({ aiConfigured: false }); });
    if (queryProof && queryItem) setBusy("Opening private espresso proof…");
    fetchAllItems()
      .then(async (inventory: AppStateItem[]) => {
        if (cancelled) return;
        setItems(inventory);
        const selected = inventory.find(entry => entry.id === queryItem);
        if (queryProof && queryItem) {
          if (!selected) throw new Error("INVALID_STUDIO_LISTING");
          const staged = await studioRequest("POST", { action: "open-espresso-proof", itemId: queryItem });
          if (cancelled) return;
          const sourceIndex = watchPhotoUrls(selected.imageUrls).indexOf(staged.url);
          if (staged.itemId !== queryItem || sourceIndex < 0 || !staged.proof) throw new Error("SOURCE_CHANGED");
          const restored = await studioRender({ action: "resume-photo", proof: staged.proof });
          if (cancelled) return;
          const manifest = { ...staged.manifest, ...restored.manifest, operatorStaged: true };
          if (manifest.sourceSha256 !== staged.prepared?.analysis?.sourceSha256 ||
              manifest.maskSha256 !== staged.prepared?.analysis?.maskSha256 ||
              restored.manifest.outputSha256 !== staged.manifest.outputSha256 ||
              restored.manifest.itemId !== queryItem || restored.manifest.url !== staged.url ||
              ![0, 1, 2, 3].includes(manifest.quarterTurns) ||
              !matchesPhotographSettings(manifest, "espresso-leather", manifest.quarterTurns)) {
            throw new Error("AI_SCENE_INVALID");
          }
          setItemId(queryItem);
          chooseInventoryPhoto(selected, staged.url, sourceIndex);
          setMode("photograph");
          setStyle("espresso-leather");
          setTurns(manifest.quarterTurns);
          setSquare(isSquareProof(manifest));
          setPrepared(staged.prepared);
          setRecipe(parseRecipe(staged.prepared.recipe));
          setPhotographResult({ imageDataUrl: restored.imageDataUrl, manifest });
          setPhotoProof(staged.proof);
          setOperatorProofHash(manifest.outputSha256);
          setCompare(true);
          return;
        }
        const index = Number(queryPhoto) - 1;
        const url = watchPhotoUrls(selected?.imageUrls)[index];
        if (selected && url) {
          setItemId(selected.id);
          chooseInventoryPhoto(selected, url, index);
        }
      })
      .catch(e => {
        if (!cancelled) setError(queryProof ? errors[e.message] || errors.ESPRESSO_PROOF_UNAVAILABLE :
          "Inventory could not be loaded. You can still upload a photograph.");
      })
      .finally(() => { if (!cancelled && queryProof && queryItem) setBusy(""); });
    return () => { cancelled = true; };
  }, [queryItem, queryPhoto, queryProof]);
  function choose(next: StudioSource | null, name = "", linked: typeof listingPhoto = null) {
    setExportReady(null);
    setSource(next);
    setSourceName(name);
    setListingPhoto(linked);
    setPhotoProof(undefined);
    setPreviewApproval("");
    setEspressoApproved(false);
    setOperatorProofHash("");
    setTurns(0);
    setUseOpenAIBackdrop(false);
    setSquare(false);
    setSavedPreview("");
    setSavedNotice("");
    setPrepared(null);
    setRendered(null);
    setPhotographResult(null);
    setReviewed(false);
    setCompare(false);
    setEditing(false);
    setError("");
    setRecipe({ ...defaultRecipe });
  }
  function chooseInventoryPhoto(entry: AppStateItem, url: string, index: number) {
    choose({ url: oakSourceUrl(url) }, (entry.titleBoutique || entry.titleRaw) + " · " + (index + 1),
      entry.status === "ACTIVE" ? { itemId: entry.id, url } : null);
  }
  function switchMode(next: StudioMode) {
    if (next === mode) return;
    setMode(next);
    setExportReady(null);
    setReviewed(false);
    setCompare(next === "photograph" && style === "espresso-leather" && !!photographResult);
    setError("");
  }
  function discardPhotograph() {
    setPhotographResult(null);
    setPhotoProof(undefined);
    setPreviewApproval("");
    setEspressoApproved(false);
    setOperatorProofHash("");
    setExportReady(null);
    setSavedNotice("");
    setReviewed(false);
    setCompare(false);
    setError("");
  }
  async function rejectPhotograph() {
    if (!photographResult || busy) return;
    if (listingPhoto && operatorProofHash === photographResult.manifest.outputSha256) {
      const response = await run<{ ok: boolean }>("Rejecting the private proof…", () => studioRequest("POST", {
        action: "reject-espresso-proof", itemId: listingPhoto.itemId, outputSha256: operatorProofHash,
      }));
      if (!response?.ok) return;
    }
    discardPhotograph();
    setSavedNotice("Proof rejected. The original and its mask are ready for another attempt.");
  }
  function change(key: keyof StudioRecipe, value: any) {
    setExportReady(null);
    setRecipe((r) => ({ ...r, [key]: value }));
    setReviewed(false);
  }
  async function run<T>(label: string, task: () => Promise<T>) {
    setBusy(label);
    setError("");
    try {
      return await task();
    } catch (e: any) {
      setError(
        errors[e.message] ||
          "Something went wrong. Check the photograph and try again.",
      );
    } finally {
      setBusy("");
    }
  }
  async function prepare(maskDataUrl?: string) {
    if (!source || controlsDisabled) return;
    if (!maskDataUrl && !window.confirm(
      "If this photograph has no transparency, automatic masking uses paid OpenAI analysis. Continue?",
    )) return;
    setExportReady(null);
    setEditing(false);
    setReviewed(false);
    const p = await run<StudioPrepared>("Preparing the watch mask…", () =>
      studioRequest("POST", { action: "prepare", source, maskDataUrl }),
    );
    if (p) {
      discardPhotograph();
      setPrepared(p);
      setRecipe(p.recipe);
      setRendered(null);
      if (mode === "manual") await render(p, p.recipe);
    }
  }
  async function openSession(file: File) {
    await run("Opening studio session…", async () => {
      if (file.size > 15_000_000) throw new Error("INVALID_STUDIO_SESSION");
      let v;
      try {
        v = JSON.parse(await file.text());
      } catch {
        throw new Error("INVALID_STUDIO_SESSION");
      }
      if (
        v?.version !== 1 || !v.source || !v.prepared?.maskDataUrl ||
        !v.prepared?.analysis?.sourceSha256
      ) throw new Error("INVALID_STUDIO_SESSION");
      const sessionRecipe = parseRecipe(v.recipe);
      const scene = v.photographResult;
      const sessionStyle: PhotographStyle = v.style === "espresso-leather" ? "espresso-leather" : "oak-study";
      const sessionTurns: QuarterTurns = [0, 1, 2, 3].includes(v.quarterTurns) ? v.quarterTurns : 0;
      const validScene = scene &&
        typeof scene.imageDataUrl === "string" &&
        /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(scene.imageDataUrl) &&
        scene.manifest?.renderMode === "source-matched-scene" &&
        scene.manifest.sourceSha256 === v.prepared.analysis.sourceSha256 &&
        scene.manifest.maskSha256 === v.prepared.analysis.maskSha256 &&
        Number.isFinite(scene.manifest.width) && scene.manifest.width > 0 &&
        Number.isFinite(scene.manifest.height) && scene.manifest.height > 0 &&
        matchesPhotographSettings(scene.manifest, sessionStyle, sessionTurns);
      let linked: typeof listingPhoto = null;
      let result: Rendered | null = validScene ? scene : null;
      let resumeError = "";
      if (v.galleryReview && result) {
        try {
          const restored = await studioRender({ action: "resume-photo", proof: v.galleryReview.proof });
          const { itemId, url, sourceSha256, outputSha256 } = restored.manifest;
          if (typeof itemId !== "string" || typeof url !== "string" ||
              (restored.manifest.stylePreset ?? "oak-study") !== sessionStyle ||
              sourceSha256 !== result.manifest.sourceSha256 || outputSha256 !== result.manifest.outputSha256) {
            throw new Error("INVALID_STUDIO_SESSION");
          }
          v.source = { url: oakSourceUrl(url) };
          linked = { itemId, url };
          // Only the server can identify a listing proof as an operator-staged review.
          result = {
            imageDataUrl: restored.imageDataUrl,
            manifest: { ...result.manifest, ...restored.manifest, operatorStaged: restored.manifest.operatorStaged },
          };
        } catch (caught) {
          const code = caught instanceof Error ? caught.message : "";
          resumeError = errors[code] || "The listing review could not be restored. The saved image is available for comparison.";
        }
      }
      setItemId(linked?.itemId ?? "");
      choose(v.source, String(v.sourceName || "Saved session"), linked);
      setPrepared(v.prepared);
      setRecipe(sessionRecipe);
      setStyle(sessionStyle);
      setTurns(sessionTurns);
      setUseOpenAIBackdrop(sessionStyle === "espresso-leather" && !!result && !isFixedBackdrop(result.manifest));
      setSquare(result ? isSquareProof(result.manifest) : sessionStyle === "espresso-leather" && v.square === true);
      setPhotographResult(result);
      setCompare(!!result && sessionStyle === "espresso-leather");
      if (linked) {
        setPhotoProof(v.galleryReview.proof);
        if (result?.manifest.operatorStaged === true) setOperatorProofHash(result.manifest.outputSha256);
      }
      if (resumeError) setError(resumeError);
      const manualSession = v.mode === "manual" || (v.mode === undefined && !result);
      setMode(manualSession && !result?.manifest.qualityHold ? "manual" : "photograph");
    });
  }
  async function photograph() {
    if (!source || !prepared || controlsDisabled || !canPhotograph) return;
    if (!fixedLeather && !window.confirm("Create this proof using one paid OpenAI image edit?")) return;
    setExportReady(null);
    setReviewed(false);
    const result = await run<Rendered & { proof?: string }>("Creating the studio photograph…", () =>
      studioRender({
        action: "photograph",
        stylePreset: style,
        ...(fixedLeather ? { backgroundMode: "fixed-leather" } : {}),
        ...(fixedSquare ? { square: true } : {}),
        ...(espresso ? { quarterTurns: turns } : {}),
        source,
        sourceSha256: prepared.analysis.sourceSha256,
        maskDataUrl: prepared.maskDataUrl,
        ...(listingPhoto ? { listing: listingPhoto } : {}),
      }),
    );
    if (result) {
      if (
        result.manifest.renderMode !== "source-matched-scene" ||
        result.manifest.sourceSha256 !== prepared.analysis.sourceSha256 ||
        result.manifest.maskSha256 !== prepared.analysis.maskSha256 ||
        isFixedBackdrop(result.manifest) !== fixedLeather ||
        isSquareProof(result.manifest) !== fixedSquare ||
        !matchesPhotographSettings(result.manifest, style, turns)
      ) {
        setError(errors.AI_SCENE_INVALID);
        return;
      }
      setPhotographResult({ imageDataUrl: result.imageDataUrl, manifest: result.manifest });
      setPreviewApproval("");
      setEspressoApproved(false);
      setOperatorProofHash("");
      setSavedNotice("");
      setPhotoProof(result.proof);
      setCompare(espresso);
    }
  }
  async function saveListingPhoto() {
    if (!listingPhoto || listingStorageUnavailable || !photoProof || !reviewed || !current || mode !== "photograph") return;
    const saved = await run<{ ok: boolean; previewApproval?: string }>("Saving reviewed gallery photo…", () =>
      studioRequest("POST", { action: "approve-photo", reviewed: true, proof: photoProof }),
    );
    if (saved?.ok && photographResult && prepared) {
      if (espresso) {
        setPreviewApproval(saved.previewApproval ?? "");
        setEspressoApproved(true);
        setSavedNotice(`Approved. The 800 × ${webHeight} WebP is saved privately.`);
        return;
      }
      const { itemId, url } = listingPhoto;
      const photo = { url, tone: "original" as const, oak: {
        itemId, outputSha256: photographResult.manifest.outputSha256 as string,
        sourceSha256: prepared.analysis.sourceSha256,
      } };
      setItems(previous => previous.map(entry => entry.id === itemId ? {
        ...entry, oakPhotoReview: [...(entry.oakPhotoReview ?? []).filter(value => value.url !== url), photo],
      } : entry));
      setPhotoProof(undefined);
      setSavedPreview("");
      setSavedNotice("Photo approved and saved to the listing draft.");
    }
  }
  async function publishPreviewCover() {
    if (!previewApproval || !reviewed || !espresso || listingStorageUnavailable || !current || !listingPhoto || busy) return;
    const result = await run<{ ok: boolean }>("Updating the preview shop…", () =>
      studioRequest("POST", { action: "release-espresso-cover", previewApproval, confirmed: true }),
    );
    if (result?.ok) {
      setPreviewApproval("");
      setSavedNotice("The preview shop now shows this cover.");
    }
  }
  async function render(p = prepared, r = recipe) {
    if (!source || !p) return;
    setExportReady(null);
    setReviewed(false);
    const v = await run<Rendered>("Rendering studio…", () =>
      studioRender({
        action: "render",
        source,
        sourceSha256: p.analysis.sourceSha256,
        maskDataUrl: p.maskDataUrl,
        recipe: r,
      }),
    );
    if (v) {
      setRendered(v);
      setRenderKey(JSON.stringify(r));
    }
  }
  async function exportImage() {
    if (!current || !reviewed || !prepared || !source) return;
    if (mode === "photograph") {
      if (!photographResult) return;
      const webUrl = espresso ? await run("Preparing the website WebP…", () => webCover(photographResult.imageDataUrl, webHeight)) : undefined;
      if (espresso && !webUrl) return;
      // Export the exact reviewed response. Never repeat a paid scene request.
      setExportReady({
        imageDataUrl: photographResult.imageDataUrl,
        webUrl,
        manifest: {
          ...photographResult.manifest,
          analysis: prepared.analysis,
          reviewedAt: new Date().toISOString(),
          maskDataUrl: prepared.maskDataUrl,
        },
      });
      return;
    }
    const v = await run<Rendered>("Preparing export…", () =>
      studioRender({
        action: "render",
        source,
        sourceSha256: prepared.analysis.sourceSha256,
        maskDataUrl: prepared.maskDataUrl,
        recipe,
        export: true,
        reviewed: true,
      }),
    );
    if (v) {
      setExportReady({
        imageDataUrl: v.imageDataUrl,
        manifest: {
          ...v.manifest,
          analysis: prepared.analysis,
          reviewedAt: new Date().toISOString(),
          maskDataUrl: prepared.maskDataUrl,
        },
      });
    }
  }
  function range(
    key: keyof StudioRecipe,
    label: string,
    min: number,
    max: number,
    step: number,
    unit = "",
  ) {
    return (
      <label className="studio-range" key={key}>
        <span>
          {label}
          <output>
            {Number(recipe[key]).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}
            {unit}
          </output>
        </span>
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={step}
          value={recipe[key]}
          onChange={(e) => change(key, +e.target.value)}
        />
      </label>
    );
  }
  return (
    <div className="virtual-studio">
      <header className="studio-heading">
        <div>
          <span className="studio-kicker">
            Modern Vintage Watches / Photography
          </span>
          <h1>Photography studio</h1>
          <p>Create and review a catalogue photograph from the watch’s original image.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link to="/admin/proofs" className="studio-status underline underline-offset-4">Compare cover proofs</Link>
          <Link to={itemId ? `/admin/portraits?item=${encodeURIComponent(itemId)}` : '/admin/portraits'}
            className="studio-status underline underline-offset-4">Review cream lighting proofs</Link>
        </div>
      </header>
      <div className={`studio-layout${mode === "photograph" ? " studio-photograph-layout" : ""}`}>
        <aside className="studio-panel studio-source">
          <div className="studio-section-heading">
            <span>01</span>
            <h2>Choose a watch</h2>
          </div>
          <label className="studio-label">
            From MVW inventory
            <select
              value={itemId}
              disabled={!!busy}
              onChange={(e) => { setItemId(e.target.value); choose(null); }}
            >
              <option value="">Select a listing</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.titleBoutique || i.titleRaw || i.id}
                </option>
              ))}
            </select>
          </label>
          {item?.status === "ACTIVE" && <p className="studio-small" role="status">
            {item.oakPhotoReview?.length ?? 0} of {photos.length} Oak Study photos approved · <Link to="/admin/inventory">Back to inventory</Link>
          </p>}
          {photos.length > 0 && (
            <div className="studio-source-grid">
              {photos.map((url, i) => (
                <button
                  key={url + i}
                  disabled={!!busy || (qualityHold && oakSourceUrl(sourceUrl) === oakSourceUrl(url))}
                  className={
                    listingPhoto?.url === url || oakSourceUrl(sourceUrl) === oakSourceUrl(url)
                      ? "selected"
                      : ""
                  }
                  aria-label={"Use photograph " + (i + 1)}
                  onClick={() => { if (item) chooseInventoryPhoto(item, url, i); }}
                >
                  <img src={url} alt={"Source photograph " + (i + 1)} />
                  {item?.oakPhotoReview?.some(photo => photo.url === url) && <span>Approved</span>}
                </button>
              ))}
            </div>
          )}
          <label className="studio-upload">
            Upload photograph
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={!!busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 3 * 1024 * 1024) {
                  setError(errors.IMAGE_TOO_LARGE);
                  return;
                }
                const data = await run("Opening photograph…", () => readFile(f));
                if (data) {
                  setItemId("");
                  choose({ dataUrl: data }, f.name);
                }
                e.target.value = "";
              }}
            />
          </label>
          <p className="studio-small">
            JPEG, PNG or WebP · up to 3 MB. Choose a complete watch at the
            intended angle. Higher-resolution inventory sources are used where
            available.
          </p>
          {source && (
            <>
              <img
                className="studio-original"
                src={sourceUrl}
                alt="Selected original photograph"
              />
              <p className="studio-filename">{sourceName}</p>
              {savedOak && <div className="studio-toolbar">
                <button disabled={!!busy} onClick={async () => {
                  if (savedPreview) return setSavedPreview("");
                  const preview = await run("Loading saved photo…", async () => readFile(await studioSavedPhoto(oakPhotoPath(savedOak))));
                  if (preview) setSavedPreview(preview);
                }}>{savedPreview ? "Hide saved Oak Study photo" : "View saved Oak Study photo"}</button>
                {savedPreview && <img className="studio-original" src={savedPreview} alt="Approved Oak Study gallery photograph" />}
              </div>}
            </>
          )}
          {qualityHold && <p className="studio-small studio-warning">Choose a different original photograph to create a new proof.</p>}
          {source && !qualityHold && (
            <>
              <p className="studio-small">Draw or import a mask to keep the watch and exclude its surroundings. Neither uses OpenAI.</p>
              <div className="studio-toolbar">
                <button className="studio-primary" disabled={!!busy} onClick={() => setEditing(true)}>
                  {prepared ? "Refine mask" : "Draw mask"}
                </button>
                <label className="studio-file-button">
                  Import mask
                  <input
                    type="file"
                    accept="image/png"
                    disabled={!!busy}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        if (f.size > 3 * 1024 * 1024)
                          setError(errors.IMAGE_TOO_LARGE);
                        else await prepare(await readFile(f));
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              <button disabled={!!busy} onClick={() => prepare()}>
                Automatic mask · possible OpenAI charge
              </button>
              <p className="studio-small" role="status">
                {config === null ? "Checking studio setup…" : config.aiConfigured
                  ? "Automatic masking uses the photo’s transparency if available. Opaque photos require paid OpenAI analysis."
                  : "OpenAI is unavailable. Automatic masking requires a photograph with transparency."}
              </p>
            </>
          )}
          {prepared && !qualityHold && (
            <div className="studio-assessment">
              <h3>Source assessment</h3>
              <p>{prepared.analysis.rationale}</p>
              <span className="studio-tag">
                {prepared.analysis.view} ·{" "}
                {prepared.analysis.method === "ai"
                  ? "AI assisted"
                  : prepared.analysis.method === "manual"
                    ? "Manual mask"
                    : "Source transparency"}
              </span>
              <ul>
                {prepared.analysis.issues.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
              {sourceNeedsReview(prepared.analysis) && (
                <p className="studio-warning">
                  Inspect this source carefully. A new photograph may be needed
                  for a convincing result.
                </p>
              )}
            </div>
          )}
        </aside>
        <section className="studio-stage-panel">
          <div
            className="studio-mode-switch"
            role="group"
            aria-label="Studio workflow"
          >
            <button
              disabled={controlsDisabled}
              aria-pressed={mode === "photograph"}
              onClick={() => switchMode("photograph")}
            >
              Studio photograph
            </button>
            <button
              disabled={controlsDisabled}
              aria-pressed={mode === "manual"}
              onClick={() => switchMode("manual")}
            >
              Manual plates
            </button>
          </div>
          {mode === "photograph" && <div className={`studio-photo-settings${fixedLeather ? " studio-fixed-settings" : ""}`}>
            <label className="studio-label">
              Photographic style
              <select value={style} disabled={controlsDisabled} onChange={e => {
                discardPhotograph();
                setUseOpenAIBackdrop(false);
                setSquare(false);
                setStyle(e.target.value as PhotographStyle);
              }}>
                <option value="espresso-leather">Espresso leather</option>
                <option value="oak-study">Oak Study · paid OpenAI edit</option>
              </select>
            </label>
            {espresso && <label className="studio-label">
              Background
              <select value={useOpenAIBackdrop ? "openai" : "fixed-leather"} disabled={controlsDisabled} onChange={e => {
                discardPhotograph();
                setUseOpenAIBackdrop(e.target.value === "openai");
                setSquare(false);
              }}>
                <option value="fixed-leather">Fixed backdrop · no AI charge</option>
                <option value="openai">OpenAI scene · paid edit</option>
              </select>
            </label>}
            {fixedLeather && <label className="studio-label">
              Cover format
              <select value={square ? "square" : "portrait"} disabled={controlsDisabled} onChange={e => {
                discardPhotograph();
                setSquare(e.target.value === "square");
              }}>
                <option value="portrait">Portrait · 4:5</option>
                <option value="square" disabled={config?.fixedSquare !== true}>Square · 1:1</option>
              </select>
            </label>}
            {espresso && <label className="studio-label">
              Position of 12 o’clock in the original
              <select value={turns} disabled={controlsDisabled} onChange={e => {
                discardPhotograph();
                setTurns(Number(e.target.value) as QuarterTurns);
              }}>
                <option value={0}>Top · already upright</option>
                <option value={3}>Right</option>
                <option value={2}>Bottom</option>
                <option value={1}>Left</option>
              </select>
            </label>}
          </div>}
          <div className="studio-stage-toolbar">
            <div>
              <span className="studio-kicker">02 / Compose</span>
              <h2>
                {mode === "photograph"
                  ? styleName
                  : preset.name}
              </h2>
            </div>
            <button
              disabled={!source || (espresso && !photographResult)}
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              {espresso ? compare ? "Enlarge proof" : "Compare side by side" : compare ? "Show studio" : "Compare source"}
            </button>
          </div>
          <div
            className={
              "studio-stage " + (espresso ? "studio-catalogue " : "") +
              (espresso && compare && photographResult ? "studio-side-by-side" :
              compare || (mode === "photograph" && !photographResult)
                ? "studio-compare"
                : "")
            }
            style={{
              aspectRatio:
                espresso && compare && photographResult ? undefined : mode === "photograph"
                  ? photographResult
                    ? `${photographResult.manifest.width}/${photographResult.manifest.height}`
                    : fixedSquare ? "1" : prepared
                      ? `${prepared.analysis.width}/${prepared.analysis.height}`
                      : "4/5"
                  : recipe.format === "landscape"
                    ? "5/4"
                    : recipe.format === "portrait"
                      ? "4/5"
                      : "1",
            }}
          >
            {espresso && compare && source && photographResult ? (
              <div className={`studio-comparison${fixedSquare ? " studio-square" : ""}`}>
                <figure><figcaption>Original photograph</figcaption>
                  <img src={sourceUrl} alt="Original watch photograph for condition comparison" /></figure>
                <figure><figcaption>{isFixedBackdrop(photographResult.manifest) ? "Fixed backdrop" : "OpenAI scene"}</figcaption>
                  <img src={photographResult.imageDataUrl} alt="Espresso leather proof for condition comparison" /></figure>
              </div>
            ) : compare && source ? (
              <img src={sourceUrl} alt="Original source for comparison" />
            ) : espresso && !source ? <div className="studio-espresso-backdrop" /> : (
              <img
                src={
                  activeResult?.imageDataUrl ||
                  (mode === "photograph" && sourceUrl
                    ? sourceUrl
                    : "/studio/" + preset.image)
                }
                alt={
                  activeResult
                    ? mode === "photograph"
                      ? styleName + " scene with the original watch photograph"
                      : "Manual watch composite in oak study"
                    : mode === "photograph" && source
                      ? "Original watch photograph awaiting a studio scene"
                      : "Empty oak study studio plate"
                }
              />
            )}{" "}
            {!source && !compare && (
              <div className="studio-empty">
                <p>Choose a photograph to begin.</p>
              </div>
            )}
            {busy && (
              <div className="studio-progress" role="status">
                <span className="studio-spinner" />
                {busy}
                <small>This can take a few minutes. Keep this tab open.</small>
              </div>
            )}
            {mode === "manual" && rendered && !current && !busy && !compare && (
              <div className="studio-stale">
                Controls changed · Render to update
              </div>
            )}
          </div>
          <div className="studio-render-bar">
            <span>
              {activeResult && `${activeResult.manifest.width} × ${activeResult.manifest.height} px · `}
              {mode === "manual" ? "Manual plate preview" : fixedLeather ? "Fixed backdrop" : "OpenAI scene"}
              {qualityHold ? " · Inspection only" : current ? " · Ready to review" : ""}
            </span>
            <button
              className="studio-primary"
              disabled={
                !prepared ||
                controlsDisabled ||
                (mode === "photograph" && !canPhotograph)
              }
              onClick={() => (mode === "photograph" ? photograph() : render())}
            >
              {mode === "manual" ? "Render manual preview" : fixedLeather
                ? photographResult ? "Rebuild fixed proof" : "Create fixed proof"
                : "Generate with OpenAI · paid"}
            </button>
          </div>
          {qualityHold ? (
            <p className="studio-quality-hold" role="status">
              <strong>Inspection only.</strong> Request a sharper front view and verify the watch’s condition before use.
            </p>
          ) : mode === "photograph" && (
            <p className="studio-small studio-scene-note">
              {config && !canPhotograph
                ? fixedLeather
                  ? "The server has not confirmed support for the fixed backdrop. Reload the page before creating a proof."
                  : "OpenAI is unavailable. Choose Espresso leather with a fixed backdrop to work without an API key."
                : fixedLeather
                  ? `The studio places the masked watch on the same leather backdrop in a ${fixedSquare ? "square" : "4:5 portrait"}. Creating this proof uses no OpenAI credits.`
                  : "Each proof uses one paid OpenAI image edit to generate the surroundings."}
              {!prepared && " Choose a photograph and prepare its mask first."}
            </p>
          )}
          {error && (
            <div className="studio-error" role="alert">
              {error}
            </div>
          )}
          {mode === "manual" && (
            <>
              <div className="studio-presets">
                {studioPresets.map((p) => (
                  <button
                    key={p.id}
                    disabled={!!busy}
                    className={recipe.preset === p.id ? "selected" : ""}
                    aria-pressed={recipe.preset === p.id}
                    onClick={() => change("preset", p.id)}
                  >
                    <img src={"/studio/" + p.image} alt="" />
                    <strong>{p.name}</strong>
                    <small>
                      {p.id === "oak-reference"
                        ? "Preferred reference"
                        : "3D set / prototype"}
                    </small>
                  </button>
                ))}
              </div>
              <p className="studio-small">
                Match the camera to the source photograph. One photograph cannot
                reveal another side of the watch. The six 3D views share one
                set; their material finish is still a prototype.
              </p>
            </>
          )}
          <div className="studio-export">
            <span className="studio-kicker">03 / Review & export</span>
            <h2>Review the photograph</h2>
            <label>
              <input
                type="checkbox"
                checked={reviewed}
                disabled={!current || !!busy}
                onChange={(e) => { setReviewed(e.target.checked); if (!e.target.checked) setExportReady(null); }}
              />
              I checked the dial text, hands, date, wear, mask edges and contact shadow against the original.
            </label>
            <div className="studio-toolbar">
              <button
                className="studio-primary"
                disabled={!reviewed || !current || !!busy}
                onClick={exportImage}
              >
                {mode === "photograph"
                  ? espresso ? "Approve for download" : "Prepare reviewed download"
                  : "Export PNG + recipe"}
              </button>
              {listingPhoto && mode === "photograph" && <button
                disabled={!photoProof || listingStorageUnavailable || (espresso && espressoApproved) || !reviewed || !current || !!busy}
                onClick={saveListingPhoto}>{espresso ? "Approve WebP for listing" : "Approve and save to listing"}</button>}
              {previewApproval && espresso && listingPhoto && !listingStorageUnavailable && <button className="studio-primary"
                disabled={!reviewed || !current || !!busy} onClick={publishPreviewCover}>Use as preview cover</button>}
              {espresso && photographResult && !espressoApproved && !qualityHold && <button disabled={!!busy}
                onClick={rejectPhotograph}>Reject proof</button>}
              {savedNotice && <p className="studio-small" role="status">{savedNotice}</p>}
              {savedNotice && !espresso && item && pendingPhoto >= 0 && <button disabled={!!busy}
                onClick={() => chooseInventoryPhoto(item, photos[pendingPhoto], pendingPhoto)}>
                Open next pending photo
              </button>}
              {exportReady && current && reviewed && (
                <span className="studio-downloads" role="status">
                  <a
                    href={exportReady.imageDataUrl}
                    download={exportName + ".png"}
                  >
                    {espresso ? `Download master PNG (${exportReady.manifest.width} × ${exportReady.manifest.height})` : "Download PNG"}
                  </a>{" "}
                  {exportReady.webUrl && <><span aria-hidden="true"> · </span><a href={exportReady.webUrl}
                    download={`${exportName}-800x${webHeight}.webp`}>Download website WebP (800 × {webHeight})</a></>}
                  {" · "}
                  <a
                    href={
                      "data:application/json;charset=utf-8," +
                      encodeURIComponent(
                        JSON.stringify(exportReady.manifest, null, 2),
                      )
                    }
                    download={
                      exportName +
                      (mode === "photograph"
                        ? "-metadata.json"
                        : "-recipe.json")
                    }
                  >
                    {mode === "photograph"
                      ? "Download metadata"
                      : "Download recipe"}
                  </a>
                </span>
              )}
              <button
                disabled={!prepared || controlsDisabled}
                onClick={() =>
                  jsonDownload(
                    {
                      version: 1,
                      source,
                      sourceName,
                      prepared,
                      recipe,
                      mode,
                      style,
                      ...(fixedSquare ? { square: true } : {}),
                      quarterTurns: turns,
                      photographResult,
                      ...(photoProof && listingPhoto ? { galleryReview: { proof: photoProof } } : {}),
                    },
                    "MVW-studio-session.json",
                  )
                }
              >
                Save session
              </button>
              <label className="studio-file-button">
                Open session
                <input
                  type="file"
                  accept="application/json"
                  disabled={!!busy}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    e.target.value = "";
                    await openSession(f);
                  }}
                />
              </label>
            </div>
            <p className="studio-small">
              {qualityHold ? "Listing approval and downloads are disabled for this proof." :
                listingStorageUnavailable && listingPhoto ? "Private listing storage needs setup. You can still review and download this proof." :
                espresso && listingPhoto ? "Approval saves a private WebP. Eligible preview listings can then use it as their cover." :
                espresso ? "Uploaded photographs are available for download. Select an inventory photograph to save a cover to its listing." :
                "Publishing to a listing is a separate step."}
            </p>
          </div>
        </section>
        {mode === "manual" && <aside className="studio-panel studio-controls">
          <div className="studio-section-heading">
            <span>↗</span>
            <h2>Manual plate controls</h2>
          </div>
          <fieldset
            hidden={mode !== "manual"}
            disabled={!!busy || mode !== "manual"}
          >
            <details open>
              <summary>Placement</summary>
              {range("x", "Horizontal position", 0.12, 0.88, 0.01)}
              {range("y", "Vertical position", 0.12, 0.88, 0.01)}
              {range("scale", "Watch scale", 0.12, 0.82, 0.01)}
              {range("rotation", "Rotation", -45, 45, 1, "°")}
            </details>
            <details open>
              <summary>Light & atmosphere</summary>
              {range(
                "backgroundExposure",
                "Background exposure",
                -1.5,
                1.5,
                0.05,
                " EV",
              )}
              {range("warmth", "Background warmth", -0.25, 0.25, 0.01)}
              {range("lightAngle", "Light direction", 0, 360, 1, "°")}
              {range("lightFalloff", "Light falloff", 0, 0.6, 0.01)}
              {range(
                "backgroundBlur",
                "Background softness",
                0,
                16,
                0.5,
                " px",
              )}
              <p className="studio-small">
                Saved backgrounds have baked focus and reflections. These
                controls adjust the background; watch detail and colour stay
                protected.
              </p>
            </details>
            <details open>
              <summary>Shadow & contact</summary>
              {range("shadowOpacity", "Cast shadow strength", 0, 0.65, 0.01)}
              {range("shadowAngle", "Shadow direction", 0, 360, 1, "°")}
              {range("shadowLength", "Shadow length", 0, 120, 1)}
              {range("shadowSoftness", "Shadow softness", 1, 30, 1)}
              {range("shadowFlatten", "Shadow perspective", 0.02, 0.65, 0.01)}
              {range("contactY", "Contact height", 0.25, 1, 0.01)}
              {range("contactAngle", "Contact angle", -45, 45, 1, "°")}
              {range("contactStrength", "Contact strength", 0, 0.65, 0.01)}
              {range("edgeFeather", "Edge feather", 0, 1.5, 0.05, " px")}
            </details>
            <details open>
              <summary>Output</summary>
              <label className="studio-label">
                Format
                <select
                  value={recipe.format}
                  onChange={(e) => change("format", e.target.value)}
                >
                  <option value="square">Square · 1:1</option>
                  <option value="landscape">Landscape · 5:4</option>
                  <option value="portrait">Portrait · 4:5</option>
                </select>
              </label>
              <label className="studio-label">
                Long edge
                <select
                  value={recipe.size}
                  onChange={(e) => change("size", +e.target.value)}
                >
                  <option value="960">960 px</option>
                  <option value="1200">1200 px</option>
                  <option value="1600">1600 px</option>
                </select>
              </label>
            </details>
            <button
              onClick={() => {
                setRecipe(prepared?.recipe || { ...defaultRecipe });
                setExportReady(null);
                setReviewed(false);
              }}
            >
              Reset controls
            </button>
          </fieldset>
        </aside>}
      </div>
      {editing && source && (
        <StudioMaskEditor
          source={sourceUrl}
          mask={prepared?.maskDataUrl}
          onApply={prepare}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
