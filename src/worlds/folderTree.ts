import { PhotoItem } from '../types/photo';

export interface FolderNode {
  id: string;
  name: string;
  path: string;
  parentId: string | null;
  childIds: string[];
  /** Photos directly hanging on this hall's walls. */
  photoIds: string[];
  /** Total items in this folder and all descendant doorways. */
  totalCount: number;
  /** Up to 4 representative photo IDs for doorway portal previews. */
  coverPhotoIds: string[];
  accentHex: string;
  virtual?: boolean;
}

export interface FolderTree {
  rootId: string;
  nodes: Map<string, FolderNode>;
  photoToNodeId: Map<string, string>;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function splitPath(raw: string): string[] {
  return raw
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[A-Za-z]:$/.test(s));
}

function commonPrefixLength(list: string[][]): number {
  if (list.length === 0) return 0;
  let len = list[0].length;
  for (let i = 1; i < list.length; i++) {
    const cur = list[i];
    let j = 0;
    while (j < len && j < cur.length && cur[j].toLowerCase() === list[0][j].toLowerCase()) {
      j++;
    }
    len = j;
    if (len === 0) break;
  }
  return len;
}

/**
 * Builds a navigable tree of folder halls from the active photo list.
 * When `autoSplit` is enabled, any hall with more than `threshold` direct photos is
 * split into Year doorways (and Month doorways inside huge years) so a flat Camera Roll
 * still turns into an explorable palace of doorways instead of a 2km corridor.
 */
export function buildFolderTree(
  photos: PhotoItem[],
  opts: { autoSplit: boolean; threshold?: number } = { autoSplit: true }
): FolderTree {
  const threshold = opts.threshold ?? 60;
  const nodes = new Map<string, FolderNode>();
  const photoToNodeId = new Map<string, string>();
  const photoById = new Map(photos.map((p) => [p.id, p]));

  const rawPaths = photos.map((p) => {
    const segs = splitPath(p.folderPath || p.folderName || 'Library');
    return segs.length > 0 ? segs : [p.folderName || 'Library'];
  });

  const prefixLen = commonPrefixLength(rawPaths);
  const keepFrom = Math.max(0, prefixLen - 1);
  const rootName = prefixLen > 0 ? rawPaths[0][prefixLen - 1] : 'All Folders';
  const rootId = 'folder:root';

  nodes.set(rootId, {
    id: rootId,
    name: rootName,
    path: rootName,
    parentId: null,
    childIds: [],
    photoIds: [],
    totalCount: 0,
    coverPhotoIds: [],
    accentHex: '#d8b278',
  });

  const ensureNode = (relSegs: string[]): string => {
    let curId = rootId;
    let curPath = rootName;
    for (const seg of relSegs) {
      curPath = `${curPath} / ${seg}`;
      const childId = `folder:${curPath.toLowerCase()}`;
      let child = nodes.get(childId);
      if (!child) {
        child = {
          id: childId,
          name: seg,
          path: curPath,
          parentId: curId,
          childIds: [],
          photoIds: [],
          totalCount: 0,
          coverPhotoIds: [],
          accentHex: '#d8b278',
        };
        nodes.set(childId, child);
        nodes.get(curId)!.childIds.push(childId);
      }
      curId = childId;
    }
    return curId;
  };

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const segs = rawPaths[i].slice(keepFrom);
    const rel =
      prefixLen > 0 && segs[0]?.toLowerCase() === rootName.toLowerCase() ? segs.slice(1) : segs;
    const nodeId = ensureNode(rel);
    nodes.get(nodeId)!.photoIds.push(photo.id);
    photoToNodeId.set(photo.id, nodeId);
  }

  // Sort direct photos chronologically inside every folder
  for (const node of nodes.values()) {
    node.photoIds.sort((a, b) => {
      const pa = photoById.get(a)!;
      const pb = photoById.get(b)!;
      return (pa.dateTaken || pa.fileName).localeCompare(pb.dateTaken || pb.fileName);
    });
  }

  // Optional auto-split for giant flat folders
  if (opts.autoSplit) {
    const snapshot = Array.from(nodes.values());
    for (const node of snapshot) {
      if (node.photoIds.length <= threshold) continue;
      const byYear = new Map<string, string[]>();
      for (const pid of node.photoIds) {
        const p = photoById.get(pid)!;
        const yKey = p.year ? String(p.year) : 'Undated';
        const list = byYear.get(yKey) || [];
        list.push(pid);
        byYear.set(yKey, list);
      }
      // Only split into years if there are at least 2 distinct buckets or we can further split by month
      const yearKeys = Array.from(byYear.keys()).sort();
      if (yearKeys.length === 1 && yearKeys[0] === 'Undated') continue;

      node.photoIds = [];
      for (const yKey of yearKeys) {
        const yPhotos = byYear.get(yKey)!;
        const yId = `${node.id}::year:${yKey}`;
        const yNode: FolderNode = {
          id: yId,
          name: yKey === 'Undated' ? 'Undated Archive' : yKey,
          path: `${node.path} / ${yKey}`,
          parentId: node.id,
          childIds: [],
          photoIds: [],
          totalCount: 0,
          coverPhotoIds: [],
          accentHex: '#d8b278',
          virtual: true,
        };
        nodes.set(yId, yNode);
        node.childIds.push(yId);

        if (yPhotos.length > threshold && yKey !== 'Undated') {
          const byMonth = new Map<number, string[]>();
          for (const pid of yPhotos) {
            const p = photoById.get(pid)!;
            const m = p.month || 1;
            const list = byMonth.get(m) || [];
            list.push(pid);
            byMonth.set(m, list);
          }
          const months = Array.from(byMonth.keys()).sort((a, b) => a - b);
          if (months.length > 1) {
            for (const m of months) {
              const mPhotos = byMonth.get(m)!;
              const mName = MONTH_NAMES[m - 1] || `Month ${m}`;
              const mId = `${yId}::month:${m}`;
              nodes.set(mId, {
                id: mId,
                name: mName,
                path: `${yNode.path} / ${mName}`,
                parentId: yId,
                childIds: [],
                photoIds: mPhotos,
                totalCount: 0,
                coverPhotoIds: [],
                accentHex: '#d8b278',
                virtual: true,
              });
              yNode.childIds.push(mId);
              for (const pid of mPhotos) photoToNodeId.set(pid, mId);
            }
            continue;
          }
        }

        yNode.photoIds = yPhotos;
        for (const pid of yPhotos) photoToNodeId.set(pid, yId);
      }
    }
  }

  // Compute totals, covers, and accent colors bottom-up
  const computeStats = (id: string): { count: number; covers: string[]; accent: string } => {
    const n = nodes.get(id)!;
    n.childIds.sort((a, b) =>
      nodes.get(a)!.name.localeCompare(nodes.get(b)!.name, undefined, { numeric: true })
    );
    let total = n.photoIds.length;
    const covers: string[] = [...n.photoIds.slice(0, 4)];
    for (const cid of n.childIds) {
      const sub = computeStats(cid);
      total += sub.count;
      for (const c of sub.covers) {
        if (covers.length < 4 && !covers.includes(c)) covers.push(c);
      }
    }
    n.totalCount = total;
    n.coverPhotoIds = covers;
    const first = covers[0] ? photoById.get(covers[0]) : undefined;
    n.accentHex = first?.dominantHex || '#d8b278';
    return { count: total, covers, accent: n.accentHex };
  };

  computeStats(rootId);
  return { rootId, nodes, photoToNodeId };
}
