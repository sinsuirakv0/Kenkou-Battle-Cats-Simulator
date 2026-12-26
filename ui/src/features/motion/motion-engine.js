const EXPECTED_HEADERS = {
  imgcut: ["[imgcut]"],
  model: ["[modelanim:model]", "[modelanim:model2]", "[mamodel]"],
  animation: ["[modelanim:animation]", "[modelanim:animation2]", "[maanim]"],
};

const TWO_PI = Math.PI * 2;

export const DEFAULT_FRAME_RATE = 30;

// 公式ARM実装の符号付き整数除算と同じく、商を0方向へ丸める。
export function nativeDivide(numerator, denominator) {
  if (denominator === 0) throw new Error("0では除算できません");
  return Math.trunc(numerator / denominator);
}

function readLines(text) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

function readInteger(line, label) {
  const value = Number(line);
  if (!Number.isInteger(value)) throw new Error(`${label} が整数ではありません: ${line}`);
  return value;
}

function readIntegerColumns(line, count, label) {
  const columns = line.split(",");
  if (columns.length < count) {
    throw new Error(`${label} の列数が不足しています: ${line}`);
  }

  const values = columns.slice(0, count).map((column, index) => {
    const value = Number(column.trim());
    if (!Number.isInteger(value)) {
      throw new Error(`${label} の ${index + 1} 列目が整数ではありません: ${line}`);
    }
    return value;
  });

  return { values, name: columns.slice(count).join(",").trim() };
}

function assertHeader(lines, expected, label) {
  if (!expected.includes(lines[0]?.toLowerCase())) {
    throw new Error(`${label} のヘッダーが不正です: ${lines[0] ?? "(空)"}`);
  }
}

export function parseImgCut(text) {
  const lines = readLines(text);
  assertHeader(lines, EXPECTED_HEADERS.imgcut, "imgcut");

  const version = readInteger(lines[1] ?? "", "imgcutのバージョン");
  const imageName = lines[2];
  const cutCount = readInteger(lines[3] ?? "", "imgcutの分割数");
  if (!imageName || cutCount < 0) {
    throw new Error("imgcut の画像名または分割数が不正です");
  }

  const cuts = Array.from({ length: cutCount }, (_, index) => {
    const row = readIntegerColumns(lines[4 + index] ?? "", 4, `imgcut #${index}`);
    const [x, y, width, height] = row.values;
    return { index, x, y, width, height, name: row.name };
  });

  return { version, imageName, cuts };
}

export function parseMaModel(text) {
  const lines = readLines(text);
  assertHeader(lines, EXPECTED_HEADERS.model, "mamodel");

  const version = readInteger(lines[1] ?? "", "mamodelのバージョン");
  const partCount = readInteger(lines[2] ?? "", "mamodelのパーツ数");
  if (partCount <= 0) throw new Error("mamodel のパーツ数が不正です");

  let cursor = 3;
  const parts = Array.from({ length: partCount }, (_, index) => {
    const row = readIntegerColumns(lines[cursor++] ?? "", 13, `mamodel part #${index}`);
    const values = row.values;
    return {
      index,
      parent: values[0],
      id: values[1],
      imageIndex: values[2],
      zIndex: values[3],
      x: values[4],
      y: values[5],
      pivotX: values[6],
      pivotY: values[7],
      scaleX: values[8],
      scaleY: values[9],
      angle: values[10],
      opacity: values[11],
      glow: values[12],
      name: row.name,
      values,
    };
  });

  let scaleUnit = 100;
  let angleUnit = 360;
  let opacityUnit = 255;
  if (version >= 1) {
    const scaleRow = readIntegerColumns(lines[cursor++] ?? "", 3, "mamodelの基準値");
    [scaleUnit, angleUnit, opacityUnit] = scaleRow.values;
  }
  if (scaleUnit === 0 || angleUnit === 0 || opacityUnit === 0) {
    throw new Error("mamodel の基準値に 0 は指定できません");
  }

  const configs = [];
  if (version >= 3) {
    const configCount = readInteger(lines[cursor++] ?? "", "mamodelの設定数");
    if (configCount < 0) throw new Error("mamodel の設定数が不正です");
    for (let index = 0; index < configCount; index += 1) {
      const row = readIntegerColumns(lines[cursor++] ?? "", 6, `mamodel config #${index}`);
      configs.push({ values: row.values, name: row.name });
    }
  }

  validateStaticParents(parts);
  return { version, parts, scaleUnit, angleUnit, opacityUnit, configs };
}

function validateStaticParents(parts) {
  for (const part of parts) {
    if (part.parent < -1 || part.parent >= parts.length || part.parent === part.index) {
      throw new Error(`mamodel part #${part.index} の親番号が不正です: ${part.parent}`);
    }
  }

  for (const part of parts) {
    const visited = new Set([part.index]);
    let parentIndex = part.parent;
    while (parentIndex >= 0) {
      if (visited.has(parentIndex)) {
        throw new Error(`mamodel part #${part.index} の親関係が循環しています`);
      }
      visited.add(parentIndex);
      parentIndex = parts[parentIndex].parent;
    }
  }
}

export function parseMaAnim(text) {
  const lines = readLines(text);
  assertHeader(lines, EXPECTED_HEADERS.animation, "maanim");

  const version = readInteger(lines[1] ?? "", "maanimのバージョン");
  const trackCount = readInteger(lines[2] ?? "", "maanimのトラック数");
  if (trackCount < 0) throw new Error("maanim のトラック数が不正です");

  let cursor = 3;
  const tracks = Array.from({ length: trackCount }, (_, index) => {
    const header = readIntegerColumns(lines[cursor++] ?? "", 3, `maanim track #${index}`);
    const keyCount = readInteger(lines[cursor++] ?? "", `maanim track #${index} のキー数`);
    if (keyCount < 0) throw new Error(`maanim track #${index} のキー数が不正です`);

    const keys = Array.from({ length: keyCount }, (_, keyIndex) => {
      const row = readIntegerColumns(lines[cursor++] ?? "", version < 1 ? 3 : 4, `maanim track #${index} key #${keyIndex}`);
      const [frame, value, easing, easingPower = 0] = row.values;
      // 0046ece0は補間番号をそのまま保存する。未知の番号はevaluateTrackで区間値0。
      return { frame, value, easing, easingPower };
    });

    const [partIndex, property, loop] = header.values;
    return {
      partIndex,
      property,
      loop,
      name: header.name,
      keys,
      firstFrame: keys[0]?.frame ?? 0,
      lastFrame: keys.at(-1)?.frame ?? 0,
    };
  });

  let lastKeyFrame = 0;
  let finiteFrameCount = 0;
  let hasInfiniteLoop = false;
  for (const track of tracks) {
    hasInfiniteLoop ||= track.loop === -1;
    if (track.keys.length === 0) continue;
    lastKeyFrame = Math.max(lastKeyFrame, track.lastFrame);
    if (track.loop !== -1) {
      const end = (track.lastFrame + Math.imul(track.lastFrame - track.firstFrame, track.loop - 1)) | 0;
      if (end >= finiteFrameCount) finiteFrameCount = (end + 1) | 0;
    }
  }
  // 一覧・再生用の表示期間はトラックの実際の周期と独立している。
  const maxFrame = Math.max(1, lastKeyFrame, finiteFrameCount - 1);
  return { version, tracks, lastKeyFrame, totalFrames: hasInfiniteLoop ? -1 : finiteFrameCount, maxFrame, frameCount: maxFrame + 1 };
}

export function createMotionProject({ image, imgcut, model, motions, textures, directTexture, groupZero = false }) {
  if ((!textures && (!image || !imgcut)) || !model || !motions) {
    throw new Error("モーションプロジェクトの必須データが不足しています");
  }

  for (const [key, motion] of Object.entries(motions)) {
    for (const track of motion.tracks) {
      if (track.partIndex < 0 || track.partIndex >= model.parts.length) {
        throw new Error(`${key}: 存在しないパーツ #${track.partIndex} を参照しています`);
      }
    }
  }

  return { image, imgcut, model, motions, textures, directTexture, groupZero };
}

function resetPart(base, partCount, model) {
  return {
    ...base,
    base,
    parent: base.parent,
    zOrder: base.zIndex * partCount + base.index,
    scaleFactorX: model.scaleUnit,
    scaleFactorY: model.scaleUnit,
    opacityFactor: model.opacityUnit,
    flipX: 1,
    flipY: 1,
    nativeScaleX: 0,
    nativeScaleY: 0,
    nativeOpacity: 0,
    nativeFlipX: false,
    nativeFlipY: false,
    matrix: null,
    vertices: null,
  };
}

export function evaluateMotion(project, motionKey, frame, options = {}) {
  const motion = project.motions[motionKey];
  if (!motion) throw new Error(`不明なモーションです: ${motionKey}`);

  const frameCount = motion.maxFrame + 1;
  // 閲覧用の全体ループと、背景の継続時間を分ける。単発トラックは末尾を保持する。
  const playbackLoop = options.loop !== false;
  const normalizedFrame = playbackLoop ? positiveModulo(frame, frameCount) : frame;
  const currentFrame = Math.floor(normalizedFrame);
  const progress = normalizedFrame - currentFrame;
  const canInterpolate = options.interpolate === true
    && progress > Number.EPSILON
    && (!playbackLoop || currentFrame < motion.maxFrame);

  let parts = evaluateIntegerPose(project, motion, currentFrame);
  const facing = options.facing ?? 1;
  if (options.interpolate === true) {
    if (canInterpolate) {
      parts = interpolatePose(parts, evaluateIntegerPose(project, motion, currentFrame + 1), progress, project.model);
    }
    calculateInterpolatedTransforms(parts, project, facing);
  } else {
    if (currentFrame > 0 && parts.some(part => part.id !== -1 && !partTexture(project, part)?.cut)) {
      const end = motion.totalFrames >= 0 ? Math.min(currentFrame, motion.maxFrame) : currentFrame;
      let previous;
      for (let at = 0; at <= end; at += 1) {
        parts = evaluateIntegerPose(project, motion, at);
        if (previous) {
          for (const part of parts) {
            part.matrix = previous[part.index].matrix;
            part.vertices = previous[part.index].vertices;
          }
        }
        calculateNativeTransforms(parts, project, facing);
        previous = parts;
      }
    } else {
      calculateNativeTransforms(parts, project, facing);
    }
  }

  return parts.sort((left, right) => left.zOrder - right.zOrder);
}

function evaluateIntegerPose(project, motion, animationFrame) {
  const { model } = project;
  const parts = model.parts.map(part => resetPart(part, model.parts.length, model));

  for (const track of motion.tracks) {
    if (!parts[track.partIndex]) continue;
    const value = evaluateTrack(track, animationFrame);
    if (value !== undefined) applyProperty(parts[track.partIndex], track.property, value, parts, model);
  }

  validateAnimatedParents(parts);
  return parts;
}

// 最終頂点ではなくローカル変換を混ぜ、回転中の四角形が潰れることを防ぐ。
function interpolatePose(currentParts, nextParts, progress, model) {
  return currentParts.map((current, index) => {
    const next = nextParts[index];
    const part = {
      ...current,
      matrix: null,
      vertices: null,
    };
    const hasStructuralChange = current.parent !== next.parent
      || current.flipX !== next.flipX
      || current.flipY !== next.flipY;
    if (hasStructuralChange) return part;

    part.x = interpolateNumber(current.x, next.x, progress);
    part.y = interpolateNumber(current.y, next.y, progress);
    part.pivotX = interpolateNumber(current.pivotX, next.pivotX, progress);
    part.pivotY = interpolateNumber(current.pivotY, next.pivotY, progress);
    part.scaleFactorX = interpolateNumber(current.scaleFactorX, next.scaleFactorX, progress);
    part.scaleFactorY = interpolateNumber(current.scaleFactorY, next.scaleFactorY, progress);
    const hasVisibilityGateSwitch = (current.opacityFactor === 0 && next.opacityFactor === model.opacityUnit)
      || (current.opacityFactor === model.opacityUnit && next.opacityFactor === 0);
    if (!hasVisibilityGateSwitch) {
      part.opacityFactor = interpolateNumber(current.opacityFactor, next.opacityFactor, progress);
    }
    part.angle = interpolateAngle(current.angle, next.angle, progress, model.angleUnit);
    part.scaleX = current.base.scaleX * part.scaleFactorX / model.scaleUnit;
    part.scaleY = current.base.scaleY * part.scaleFactorY / model.scaleUnit;
    part.opacity = current.base.opacity * part.opacityFactor / model.opacityUnit;
    return part;
  });
}

function interpolateNumber(current, next, progress) {
  return current + (next - current) * progress;
}

function interpolateAngle(current, next, progress, angleUnit) {
  let difference = next - current;
  if (angleUnit > 0) {
    difference = positiveModulo(difference + angleUnit / 2, angleUnit) - angleUnit / 2;
    if (difference === -angleUnit / 2 && next > current) difference = angleUnit / 2;
  }
  return current + difference * progress;
}

function positiveModulo(value, divisor) {
  if (divisor === 0) return 0;
  return ((value % divisor) + divisor) % divisor;
}

function resolveTrackFrame(track, frame) {
  const { loop, firstFrame, lastFrame } = track;
  if (frame < lastFrame || lastFrame === firstFrame) return frame;
  const period = (lastFrame - firstFrame) | 0;
  const elapsed = (frame - firstFrame) | 0;
  const cycles = (elapsed / period) | 0;
  if (loop === -1 || (loop > 0 && cycles < loop)) {
    return (firstFrame + elapsed - Math.imul(cycles, period)) | 0;
  }
  return lastFrame;
}

// 編集側が、描画時のフォールバックより前に親キーを検証するために同じ補間を使う。
export {evaluateTrack as evaluateMaAnimTrackValue};

function evaluateTrack(track, frame) {
  const { keys } = track;
  if (keys.length === 0 || frame < keys[0].frame) return undefined;
  frame = resolveTrackFrame(track, frame);
  const last = keys.at(-1);
  if (keys[0].frame === last.frame) return keys[0].value;
  if (frame === last.frame) return last.value;

  for (let index = 0; index + 1 < keys.length; index += 1) {
    const current = keys[index];
    const next = keys[index + 1];
    if (frame < current.frame || frame >= next.frame) continue;

    if (current.easing === 1) return current.value;
    if (current.easing === 3) return evaluateLagrange(keys, index, frame);

    const numerator = (frame - current.frame) | 0;
    const denominator = (next.frame - current.frame) | 0;
    const delta = (next.value - current.value) | 0;
    if (current.easing === 0) {
      return (current.value + ((Math.imul(delta, numerator) / denominator) | 0)) | 0;
    }
    if (current.easing !== 2) return 0;

    const progress = numerator / denominator;
    const power = current.easingPower;
    const eased = power < 0
      ? Math.sqrt(1 - Math.pow(1 - progress, (-power) | 0))
      : 1 - Math.sqrt(1 - Math.pow(progress, power));
    return truncateFusedInterpolation(current.value, delta, eased);
  }

  return 0;
}

const doubleBits = new DataView(new ArrayBuffer(8));

function truncateArmInteger(value) {
  return Math.trunc(Math.max(-0x80000000, Math.min(0x7fffffff, value))) || 0;
}

function truncateFusedInterpolation(start, delta, weight) {
  const product = delta * weight;
  const sum = start + product;
  // 整数境界から離れていれば二重丸めで切り捨て結果は変わらない。
  if (!Number.isFinite(sum) || Math.abs(weight) < 2 ** -87 || Math.abs(weight) >= 2 ** 53 || weight === 1 ||
      Math.abs(sum - Math.round(sum)) > (Math.abs(start) + Math.abs(product)) * Number.EPSILON) {
    return truncateArmInteger(sum);
  }

  // 倍精度の仮数に展開し、積和を厳密に求めてから一度だけ丸める。
  doubleBits.setFloat64(0, weight);
  const bits = doubleBits.getBigUint64(0);
  const exponent = 1075 - Number((bits >> 52n) & 0x7ffn);
  const significand = (bits & ((1n << 52n) - 1n)) | (1n << 52n);
  const signedDelta = weight < 0 ? -delta : delta;
  const exact = (BigInt(start) << BigInt(exponent)) + BigInt(signedDelta) * significand;
  return truncateArmInteger(Number(exact) * 2 ** -exponent);
}

function evaluateLagrange(keys, index, frame) {
  let low = index;
  let high = index;
  while (low > 0 && keys[low - 1].easing === 3) low -= 1;
  while (high < keys.length - 1) {
    high += 1;
    if (keys[high].easing !== 3) break;
  }

  let sum = 0n;
  for (let current = low; current <= high; current += 1) {
    let value = BigInt(keys[current].value) << 12n;
    for (let other = low; other <= high; other += 1) {
      if (other === current) continue;
      value = divideBigIntTowardZero(
        BigInt.asIntN(64, value * BigInt(frame - keys[other].frame)),
        BigInt(keys[current].frame - keys[other].frame),
      );
    }
    sum += value;
  }
  return Number(BigInt.asIntN(32, BigInt.asIntN(64, sum) / 4096n));
}

function divideBigIntTowardZero(numerator, denominator) {
  return denominator === 0n ? 0n : BigInt.asIntN(64, numerator / denominator);
}

function applyProperty(part, property, value, parts, model) {
  const base = part.base;
  if (property === 0) part.parent = Math.trunc(value);
  else if (property === 1) part.id = Math.trunc(value);
  else if (property === 2) part.imageIndex = Math.trunc(value);
  else if (property === 3) {
    part.zIndex = Math.trunc(value);
    part.zOrder = part.zIndex * parts.length + part.index;
  } else if (property === 4) part.x = (base.x + value) | 0;
  else if (property === 5) part.y = (base.y + value) | 0;
  else if (property === 6) part.pivotX = (base.pivotX + value) | 0;
  else if (property === 7) part.pivotY = (base.pivotY + value) | 0;
  else if (property === 8) {
    part.scaleFactorX = value;
    part.scaleFactorY = value;
    part.scaleX = scaleCoordinate(base.scaleX, value, model.scaleUnit, false);
    part.scaleY = scaleCoordinate(base.scaleY, value, model.scaleUnit, false);
  } else if (property === 9) {
    part.scaleFactorX = value;
    part.scaleX = scaleCoordinate(base.scaleX, value, model.scaleUnit, false);
  } else if (property === 10) {
    part.scaleFactorY = value;
    part.scaleY = scaleCoordinate(base.scaleY, value, model.scaleUnit, false);
  } else if (property === 11) part.angle = (base.angle + value) | 0;
  else if (property === 12) {
    part.opacityFactor = value;
    part.opacity = scaleCoordinate(base.opacity, value, model.opacityUnit, false);
  } else if (property === 13) part.flipX = value === 0 ? 1 : -1;
  else if (property === 14) part.flipY = value === 0 ? 1 : -1;
}

// 全トラック反映後の親グラフを検査し、根の -1 を保持する。
function validateAnimatedParents(parts) {
  for (const part of parts) {
    let parent = part.parent;
    const visited = new Set([part.index]);
    while (parent >= 0 && parent < parts.length && !visited.has(parent)) {
      visited.add(parent);
      parent = parts[parent].parent;
    }
    if (parent !== -1) part.parent = part.index === 0 ? -1 : 0;
  }
}

function calculateNativeTransforms(parts, project, facing) {
  calculateTransforms(parts, project, facing, false);
}

function calculateInterpolatedTransforms(parts, project, facing) {
  calculateTransforms(parts, project, facing, true);
}

function calculateTransforms(parts, project, facing, interpolated) {
  const pending = new Set(parts.map(part => part.index));
  const completed = new Set([-1]);
  while (pending.size > 0) {
    let progressed = false;
    for (const index of [...pending]) {
      const part = parts[index];
      if (!completed.has(part.parent)) continue;
      calculatePartTransform(
        part,
        part.parent >= 0 ? parts[part.parent] : null,
        project,
        facing,
        interpolated,
      );
      pending.delete(index);
      completed.add(index);
      progressed = true;
    }
    if (!progressed) throw new Error("アニメーション後の親関係を解決できません");
  }
}

function partTexture(project, part) {
  if (part.id === -1) return undefined;
  const texture = project.textures
    ? project.textures[project.directTexture ?? (project.groupZero ? 0 : part.id)]
    : part.id >= 0 ? project : undefined;
  if (!texture) return undefined;
  const { image } = texture;
  const width = image?.naturalWidth || image?.width;
  const height = image?.naturalHeight || image?.height;
  const cut = texture.whole ? { x: 0, y: 0, width, height } : texture.imgcut?.cuts[part.imageIndex];
  return { image, width, height, cut, whole: texture.whole === true };
}

function calculatePartTransform(part, parent, project, facing, interpolated) {
  const { model } = project;
  const scaleUnit = model.scaleUnit;
  const opacityUnit = model.opacityUnit;
  const transform = interpolated ? transformInterpolatedPoint : transformPoint;
  const scale = (factor, value, unit) => scaleCoordinate(factor, value, unit, interpolated);
  const add = interpolated ? (a, b) => a + b : (a, b) => (a + b) | 0;
  part.usesInterpolatedMath = interpolated;
  const cut = partTexture(project, part)?.cut;

  if (!parent) {
    part.nativeScaleX = scale(part.base.scaleX, part.scaleFactorX, scaleUnit);
    part.nativeScaleY = scale(part.base.scaleY, part.scaleFactorY, scaleUnit);
    part.nativeOpacity = scale(part.base.opacity, part.opacityFactor, opacityUnit);
    if (facing < 0) part.nativeScaleX = add(0, -part.nativeScaleX);
    part.nativeFlipX = part.flipX < 0;
    part.nativeFlipY = part.flipY < 0;
  } else {
    part.nativeScaleX = inheritFactor(part.base.scaleX, part.scaleFactorX, parent.nativeScaleX, scaleUnit, interpolated);
    part.nativeScaleY = inheritFactor(part.base.scaleY, part.scaleFactorY, parent.nativeScaleY, scaleUnit, interpolated);
    part.nativeOpacity = inheritFactor(part.base.opacity, part.opacityFactor, parent.nativeOpacity, opacityUnit, interpolated);
    part.nativeFlipX = (part.flipX < 0) !== parent.nativeFlipX;
    part.nativeFlipY = (part.flipY < 0) !== parent.nativeFlipY;
  }

  if (part.flipX < 0) part.nativeScaleX = add(0, -part.nativeScaleX);
  if (part.flipY < 0) part.nativeScaleY = add(0, -part.nativeScaleY);
  // 整数姿勢の無効cutは継承値まで更新し、以前の描画行列を保持する。
  if (!interpolated && part.id !== -1 && !cut) {
    part.matrix ??= [0, 0, 0, 0, 0, 0];
    return;
  }
  part.matrix = parent
    ? translateMatrix(parent.matrix, scale(parent.nativeScaleX, part.x, scaleUnit),
      scale(parent.nativeScaleY, part.y, scaleUnit), interpolated)
    : createTranslationMatrix(add(part.x, -part.base.x), add(part.y, -part.base.y));

  let angle = interpolated
    ? Math.fround(part.angle * TWO_PI / model.angleUnit)
    : Math.fround(Math.fround(Math.fround(part.angle) * 360) / Math.fround(model.angleUnit)) * Math.PI / 180;
  if (facing < 0) angle = -angle;
  if (part.nativeFlipX !== part.nativeFlipY) angle = -angle;
  part.matrix = rotateMatrix(part.matrix, angle, interpolated);

  if (part.id === -1 && !interpolated) {
    part.vertices = (part.vertices ?? Array.from({ length: 4 }, () => ({ x: 0, y: 0 })))
      .map(({ x, y }) => transform(part.matrix, x, y));
    return;
  }
  if (!cut) return;

  const left = scale(-part.nativeScaleX, part.pivotX, scaleUnit);
  const top = scale(-part.nativeScaleY, part.pivotY, scaleUnit);
  const right = add(left, scale(part.nativeScaleX, cut.width, scaleUnit));
  const bottom = add(top, scale(part.nativeScaleY, cut.height, scaleUnit));
  part.vertices = [
    transform(part.matrix, left, top),
    transform(part.matrix, left, bottom),
    transform(part.matrix, right, bottom),
    transform(part.matrix, right, top),
  ];
}

function scaleCoordinate(scale, coordinate, unit, interpolated) {
  if (interpolated) return scale * coordinate / unit;
  return (Math.imul(scale, coordinate) / unit) | 0;
}

function inheritFactor(base, factor, parent, unit, interpolated) {
  const product = base * factor * parent;
  if (interpolated) return product / unit / unit;
  if (Number.isSafeInteger(product)) return Math.trunc(Math.trunc(product / unit) / unit) | 0;
  const exact = BigInt.asIntN(64, BigInt(base) * BigInt(factor) * BigInt(parent));
  return Number(BigInt.asIntN(32, exact / BigInt(unit) / BigInt(unit)));
}

function createTranslationMatrix(x, y) {
  return [1, 0, Math.fround(x), 0, 1, Math.fround(y)];
}

// 2つの単精度値の積は倍精度で正確。和が単精度の中点に丸まった場合だけ誤差を補う。
const floatBits = new DataView(new ArrayBuffer(4));

function floatMultiplyAdd(a, b, c) {
  const product = a * b;
  const sum = product + c;
  const rounded = Math.fround(sum);
  if (sum === rounded || !Number.isFinite(rounded)) return rounded;
  const cRounded = sum - product;
  const error = (product - (sum - cRounded)) + (c - cRounded);
  if (error === 0 || (error > 0) !== (sum > rounded)) return rounded;
  floatBits.setFloat32(0, rounded);
  const bits = floatBits.getUint32(0);
  const step = rounded === 0 || (rounded > 0) === (sum > rounded) ? 1 : -1;
  floatBits.setUint32(0, bits + step);
  const adjacent = floatBits.getFloat32(0);
  return (rounded + adjacent) / 2 === sum ? adjacent : rounded;
}

function translateRow(matrix, index, x, y) {
  const product = Math.fround(matrix[index + 1] * Math.fround(y));
  return Math.fround(matrix[index + 2] + floatMultiplyAdd(matrix[index], Math.fround(x), product));
}

function translateMatrix(matrix, x, y, interpolated) {
  const point = interpolated ? transformInterpolatedPoint(matrix, x, y)
    : { x: translateRow(matrix, 0, x, y), y: translateRow(matrix, 3, x, y) };
  const result = matrix.slice();
  result[2] = point.x;
  result[5] = point.y;
  return result;
}

function rotateMatrix(matrix, angle, interpolated) {
  if (interpolated && angle === 0) return matrix;
  const sine = Math.fround(Math.sin(angle)), cosine = Math.fround(Math.cos(angle));
  const [a, b, tx, c, d, ty] = matrix;
  const combine = interpolated ? (x, y, z) => Math.fround(Math.fround(x * y) + z) : floatMultiplyAdd;
  return [
    combine(a, cosine, Math.fround(sine * b)),
    combine(-a, sine, Math.fround(cosine * b)),
    tx,
    combine(c, cosine, Math.fround(sine * d)),
    combine(-c, sine, Math.fround(cosine * d)),
    ty,
  ];
}

function transformPoint(matrix, x, y) {
  return {
    x: truncateArmInteger(translateRow(matrix, 0, x, y)),
    y: truncateArmInteger(translateRow(matrix, 3, x, y)),
  };
}

function transformInterpolatedPoint(matrix, x, y) {
  return {
    x: Math.fround(matrix[2] + Math.fround(matrix[1] * y) + Math.fround(matrix[0] * x)),
    y: Math.fround(matrix[5] + Math.fround(matrix[4] * y) + Math.fround(matrix[3] * x)),
  };
}

function calculateModelAnchor(parts, model, configIndex = 0) {
  const config = model.configs[configIndex]?.values;
  if (!config) return { x: 0, y: 0 };
  const targetIndex = config[0] < 0 ? 0 : config[0];
  const target = parts.find(part => part.index === targetIndex);
  if (!target?.matrix) return { x: 0, y: 0 };
  const transform = target.usesInterpolatedMath ? transformInterpolatedPoint : transformPoint;
  const localX = scaleCoordinate(target.nativeScaleX, config[2] - target.pivotX, model.scaleUnit, target.usesInterpolatedMath);
  const localY = scaleCoordinate(target.nativeScaleY, config[3] - target.pivotY, model.scaleUnit, target.usesInterpolatedMath);
  return transform(target.matrix, localX, localY);
}

// モデルの設定点を描画と同じ整数変換で評価する。
export function modelConfigPoint(project, configIndex = 0, motionKey, frame = 0) {
  let parts;
  if (project.motions?.[motionKey]) parts = evaluateMotion(project, motionKey, frame, { loop: false });
  else {
    parts = project.model.parts.map(part => resetPart(part, project.model.parts.length, project.model));
    calculateNativeTransforms(parts, project, 1);
  }
  return calculateModelAnchor(parts, project.model, configIndex);
}

export function buildNativeDrawPackets(project, motionKey, frame, options = {}) {
  const {
    originX = 0,
    originY = 0,
    scale = 1,
    facing = 1,
    alpha = 1,
    useModelAnchor = true,
    interpolate = false,
    loop = true,
  } = options;
  const parts = evaluateMotion(project, motionKey, frame, { facing, interpolate, loop });
  const anchor = useModelAnchor ? calculateModelAnchor(parts, project.model) : { x: 0, y: 0 };
  const externalAlpha = Math.trunc(Math.max(0, Math.min(1, alpha)) * 255);
  let blendMode = 0;
  const packets = [];
  for (const part of parts) {
    const texture = partTexture(project, part);
    if (texture && part.glow >= 0 && part.glow < 4) blendMode = part.glow;
    if (!texture?.cut || !part.vertices) continue;
    const { image, cut, width: imageWidth, height: imageHeight } = texture;
    if (!(imageWidth > 0) || !(imageHeight > 0)) {
      throw new Error("スプライトシートの寸法を取得できません");
    }
    const opacityByte = part.usesInterpolatedMath
      ? part.nativeOpacity * 255 / project.model.opacityUnit
      : scaleCoordinate(part.nativeOpacity, 255, project.model.opacityUnit, false);
    const finalAlpha = part.usesInterpolatedMath
      ? opacityByte * externalAlpha / 255
      : externalAlpha === 255 ? opacityByte : nativeDivide(Math.imul(opacityByte, externalAlpha), 255);
    if (finalAlpha === 0) continue;

    packets.push({
      partIndex: part.index,
      ...(project.textures && { image }),
      blendMode,
      opacity: finalAlpha / 255,
      rgbOpacity: part.usesInterpolatedMath ? finalAlpha / 255 : Math.fround(Math.imul(255, finalAlpha)) / 65025,
      positions: part.vertices.flatMap(vertex => [
        originX + (vertex.x - anchor.x) * scale,
        originY + (vertex.y - anchor.y) * scale,
      ]),
      uvs: [
        cut.x / imageWidth,
        cut.y / imageHeight,
        cut.x / imageWidth,
        (cut.y + cut.height) / imageHeight,
        (cut.x + cut.width) / imageWidth,
        (cut.y + cut.height) / imageHeight,
        (cut.x + cut.width) / imageWidth,
        cut.y / imageHeight,
      ],
    });
  }

  return { parts, packets, anchor };
}

export function drawMotionFrame(renderer, project, motionKey, frame, options = {}) {
  if (!renderer || typeof renderer.drawPackets !== "function") {
    throw new Error("drawMotionFrameにはNativeWebGLRendererが必要です");
  }
  const result = buildNativeDrawPackets(project, motionKey, frame, options);
  renderer.drawPackets(project.image, result.packets);
  return result.parts;
}
