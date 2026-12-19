import { useEffect, useRef } from "react";
import { Leaf } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { summarizeTreeStatus, treeStatuses } from "./familyTreeStatus.mjs";
import referenceTree from "../assets/images/User attachment.png";
import straightTree from "../assets/images/family-tree-reference-trunk.png";
import referenceLimb from "../assets/images/family-tree-reference-limb.png";
import "./FamilyTree.css";

const WIDTH = 480;
const HEIGHT = WIDTH * 1312 / 1199;
const CENTER = WIDTH / 2;
const TIER_HEIGHT = 112;
const REFERENCE_CROWNS = [[.237, .38], [.804, .373], [.32, .155], [.716, .157]];
const SMALL_TREE_CROWNS = [[.236, .45], [.766, .45], [.746, .205]];

function treeLayout(owner, members) {
  const usesReference = members.length >= REFERENCE_CROWNS.length;
  const extraMembers = Math.max(0, members.length - REFERENCE_CROWNS.length);
  const addedHeight = Math.ceil(extraMembers / 2) * TIER_HEIGHT;
  const nodes = members.map((member, index) => {
    const position = usesReference ? REFERENCE_CROWNS[index]
      : members.length === 1 ? SMALL_TREE_CROWNS[1] : SMALL_TREE_CROWNS[index];
    if (position) return { ...member, x: position[0] * WIDTH, y: position[1] * HEIGHT, addedLimb: !usesReference };
    const offset = index - REFERENCE_CROWNS.length;
    return { ...member, x: WIDTH * (offset % 2 ? .76 : .24),
      y: HEIGHT * .67 + 48 + Math.floor(offset / 2) * TIER_HEIGHT, addedLimb: true };
  });
  return {
    usesReference, addedHeight, height: HEIGHT + addedHeight,
    exact: usesReference && addedHeight === 0,
    nodes: [{ ...owner, x: CENTER, y: HEIGHT * (usesReference ? .612 : .21), primary: true }, ...nodes],
  };
}

const artwork = new Map();
function loadArtwork(url) {
  if (!artwork.has(url)) {
    const image = new Image();
    image.src = url;
    artwork.set(url, image.decode().then(() => image).catch((error) => {
      artwork.delete(url);
      throw error;
    }));
  }
  return artwork.get(url);
}

// Map the base and leafy end of the source limb onto a member's branch.
function paintLimb(ctx, image, x, y) {
  const side = x < CENTER ? -1 : 1;
  const base = [image.width * .055, image.height * .975];
  const target = [image.width * .73, image.height * .30];
  const root = [CENTER - side * 5, y + 89];
  const dx = x - root[0];
  const dy = y - root[1];
  const srcX = (target[0] - base[0]) * side;
  const srcY = target[1] - base[1];
  const scale = Math.hypot(dx, dy) / Math.hypot(srcX, srcY);
  ctx.save();
  ctx.translate(...root);
  ctx.rotate(Math.atan2(dy, dx) - Math.atan2(srcY, srcX));
  ctx.scale(scale * side, scale);
  ctx.drawImage(image, -base[0], -base[1]);
  ctx.restore();
}

function drawTree(canvas, { height, addedHeight, nodes }, scene, limb) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, WIDTH, height);

  if (addedHeight) {
    // Expand the clear trunk space between the illustrated crown and the roots.
    const split = [0, .609, .816, 1];
    for (let i = 0; i < 3; i++) {
      const start = split[i];
      const span = split[i + 1] - start;
      ctx.drawImage(scene, 0, start * scene.height, scene.width, span * scene.height,
        0, start * HEIGHT + (i === 2 ? addedHeight : 0), WIDTH, span * HEIGHT + (i === 1 ? addedHeight : 0));
    }
  } else {
    ctx.drawImage(scene, 0, 0, WIDTH, HEIGHT);
  }
  for (const node of [...nodes].reverse()) {
    if (node.addedLimb) paintLimb(ctx, limb, node.x, node.y);
  }
}

function StatusLeaf({ id, label }) {
  return <span className={`fk-family-tree-leaf fk-family-tree-leaf--${id}`} role="img" aria-label={label} title={label}>
    <Leaf size={16} fill="currentColor" aria-hidden="true" />
  </span>;
}

export default function FamilyTree({ owner, members, status }) {
  const canvas = useRef(null);
  const layout = treeLayout(owner, members);
  const { byProfile, counts } = summarizeTreeStatus(layout.nodes, status.snapshot, status.complete);
  useEffect(() => {
    if (layout.exact || !members.length) return;
    let active = true;
    Promise.all([loadArtwork(layout.usesReference ? referenceTree : straightTree), loadArtwork(referenceLimb)])
      .then(([scene, limb]) => { if (active && canvas.current) drawTree(canvas.current, layout, scene, limb); })
      .catch((error) => { if (active) console.error("Family tree artwork could not load.", error); });
    return () => { active = false; };
  }, [layout, members.length]);

  return (
    <section className="fk-family-tree" aria-label="Family tree">
      <div className="fk-family-tree-stage" style={{ aspectRatio: `${WIDTH} / ${layout.height}` }}>
        {layout.exact || !members.length
          ? <img className="fk-family-tree-scene" src={layout.exact ? referenceTree : straightTree} alt="" />
          : <canvas ref={canvas} width={WIDTH * 2} height={Math.ceil(layout.height * 2)} aria-hidden="true" />}
        <ul className="fk-family-tree-members">
          {layout.nodes.map((node) => (
            <li key={node.id} className={`fk-family-tree-member${node.primary ? " fk-family-tree-owner" : ""}`}
              style={{ left: `${node.x / WIDTH * 100}%`, top: `${node.y / layout.height * 100}%` }}>
              <button type="button" className="fk-family-tree-profile" onClick={node.onOpen}
                aria-label={node.primary ? "Open my profile" : `Open ${node.name} profile`}>
                <ProfileAvatar memberId={node.memberId} connectedPhotoUrl={node.connectedPhotoUrl}
                  name={node.name} className="fk-family-tree-avatar" />
                <span className="fk-family-tree-relationship">{node.relationship || "Family member"}</span>
              </button>
              {byProfile.has(node.id) && <span className="fk-family-tree-leaves">
                {byProfile.get(node.id).map((item) => <StatusLeaf key={item.id} {...item} />)}
              </span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="fk-family-tree-status" role="status" aria-label="Family tree status">
        <ul className="fk-family-tree-status-counts">
          {treeStatuses.map(({ id, label }) => <li key={id}>
            <span aria-hidden="true"><StatusLeaf id={id} label={label} /></span>
            <span><strong>{status.complete || counts[id] ? counts[id] : "—"}</strong><small>{label}</small></span>
          </li>)}
        </ul>
        {!status.complete && <p>{status.error ? "Some status data is unavailable." : "Checking family status…"}</p>}
        {status.complete && byProfile.size < layout.nodes.length && <p>Status is unavailable for some shared profiles.</p>}
      </div>
    </section>
  );
}
