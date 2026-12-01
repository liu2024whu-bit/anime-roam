/* Browser inference for the land-cover and character models. */
"use strict";

const models = new Map();
const runners = { cnn, resnet, transformer };
const sceneArchitectures = new Set(["cnn", "resnet", "transformer"]);
const characterArchitectures = new Set(["cnn", "resnet", "mobilenet-v3"]);
let sceneFrame;

function load(modelId, bundle) {
  const custom = modelId === "custom-characters";
  const characters = modelId === "characters" || custom;
  if (!characters && !sceneArchitectures.has(modelId)) throw new Error("Unknown model");
  if (models.has(modelId)) return models.get(modelId);
  let pack;
  if (custom) {
    importScripts("../../js/character-model-package.js");
    pack = self.RoamCharacterPackage.validate(bundle).model;
  } else {
    importScripts(characters ? "../character-recognition/data/web_characters.js" : "data/web_" + modelId + ".js");
    pack = self.landCoverPack;
    delete self.landCoverPack;
  }
  const architecture = custom ? "cnn" : characters ? pack?.architecture : modelId;
  if (pack?.version !== 1 || pack.architecture !== architecture ||
      (characters && !characterArchitectures.has(architecture))) {
    throw new Error("Invalid model weights");
  }
  const bytes = atob(pack.values);
  const tensors = new Map();
  for (const [name, { shape, offset, scale, floats }] of Object.entries(pack.tensors)) {
    if (floats) {
      tensors.set(name, { shape, data: Float32Array.from(floats) });
      continue;
    }
    const length = shape.reduce((product, size) => product * size, 1);
    const data = new Float32Array(length);
    const channelSize = length / shape[0];
    const channelwise = Array.isArray(scale);
    for (let i = 0; i < length; i++) {
      const byte = bytes.charCodeAt(offset + i);
      data[i] = (byte < 128 ? byte : byte - 256) * (channelwise ? scale[Math.floor(i / channelSize)] : scale);
    }
    tensors.set(name, { shape, data });
  }
  const model = { architecture, size: pack.size, mean: pack.mean, std: pack.std, ...pack.structure, tensors };
  models.set(modelId, model);
  return model;
}

function imageTensor(model, rgba) {
  const area = model.size ** 2;
  if (rgba.length !== area * 4) throw new Error("Invalid image dimensions");
  const data = new Float32Array(area * 3);
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < area; i++) {
      data[channel * area + i] = (rgba[i * 4 + channel] / 255 - model.mean[channel]) / model.std[channel];
    }
  }
  return { data, channels: 3, size: model.size };
}

function bilinearKernel(sourceSize, targetSize) {
  const ratio = sourceSize / targetSize;
  return Array.from({ length: targetSize }, (_, index) => {
    const center = (index + .5) * ratio;
    const start = Math.max(0, Math.floor(center - ratio + .5));
    const end = Math.min(sourceSize, Math.floor(center + ratio + .5));
    const weights = Array.from({ length: end - start }, (_, offset) =>
      Math.max(0, 1 - Math.abs((start + offset + .5 - center) / ratio)));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return { start, weights: weights.map(weight => weight / total) };
  });
}

function resizeRows(pixels, width, height, kernel) {
  const output = new Uint8ClampedArray(kernel.length * height * 4);
  for (const [column, { start, weights }] of kernel.entries()) {
    for (let row = 0; row < height; row++) {
      const inputOffset = (row * width + start) * 4;
      const targetOffset = (column * height + row) * 4;
      for (let channel = 0; channel < 3; channel++) {
        let value = 0;
        for (let tap = 0; tap < weights.length; tap++) {
          value += pixels[inputOffset + tap * 4 + channel] * weights[tap];
        }
        output[targetOffset + channel] = Math.round(value);
      }
      output[targetOffset + 3] = 255;
    }
  }
  return output;
}

function resizeFrame(pixels, sourceSize, targetSize) {
  if (pixels.length !== sourceSize ** 2 * 4) throw new Error("Invalid input dimensions");
  // Widen the bilinear filter when shrinking, as Pillow does during training.
  // Each pass transposes its output so the next one uses the same row filter.
  const kernel = bilinearKernel(sourceSize, targetSize);
  const horizontal = resizeRows(pixels, sourceSize, sourceSize, kernel);
  return resizeRows(horizontal, sourceSize, targetSize, kernel);
}

function conv(model, name, input, stride = 1, padding = null, groups = 1) {
  const weights = model.tensors.get(name + ".weight");
  const bias = model.tensors.get(name + ".bias").data;
  const [channels, inputs, kernel] = weights.shape;
  const pad = padding ?? Math.floor(kernel / 2);
  const size = Math.floor((input.size + 2 * pad - kernel) / stride) + 1;
  const area = size * size;
  const sourceArea = input.size ** 2;
  const data = new Float32Array(channels * area);
  for (let output = 0; output < channels; output++) {
    const outputBase = output * area;
    const inputGroup = Math.floor(output / (channels / groups)) * inputs;
    data.fill(bias[output], outputBase, outputBase + area);
    for (let channel = 0; channel < inputs; channel++) {
      const weightBase = (output * inputs + channel) * kernel * kernel;
      const inputBase = (inputGroup + channel) * sourceArea;
      for (let ky = 0; ky < kernel; ky++) {
        const y0 = Math.max(0, Math.ceil((pad - ky) / stride));
        const y1 = Math.min(size, Math.floor((input.size - 1 + pad - ky) / stride) + 1);
        for (let kx = 0; kx < kernel; kx++) {
          const factor = weights.data[weightBase + ky * kernel + kx];
          const x0 = Math.max(0, Math.ceil((pad - kx) / stride));
          const x1 = Math.min(size, Math.floor((input.size - 1 + pad - kx) / stride) + 1);
          for (let y = y0; y < y1; y++) {
            const sourceRow = inputBase + (y * stride + ky - pad) * input.size + kx - pad;
            const outputRow = outputBase + y * size;
            for (let x = x0; x < x1; x++) {
              data[outputRow + x] += factor * input.data[sourceRow + x * stride];
            }
          }
        }
      }
    }
  }
  return { data, channels, size };
}

function relu(tensor) {
  for (let i = 0; i < tensor.data.length; i++) {
    if (tensor.data[i] < 0) tensor.data[i] = 0;
  }
  return tensor;
}

function hardSigmoid(value) {
  return Math.max(0, Math.min(1, (value + 3) / 6));
}

function channelGate(model, name, input) {
  const { channels, size, data } = input;
  const area = size * size;
  const averages = new Float32Array(channels);
  for (let channel = 0; channel < channels; channel++) {
    let sum = 0;
    const offset = channel * area;
    for (let at = 0; at < area; at++) sum += data[offset + at];
    averages[channel] = sum / area;
  }
  const hidden = linear(model, name + ".reduce", averages).map((value) => Math.max(0, value));
  const gains = linear(model, name + ".expand", hidden);
  for (let channel = 0; channel < channels; channel++) {
    const gain = hardSigmoid(gains[channel]);
    const offset = channel * area;
    for (let at = 0; at < area; at++) data[offset + at] *= gain;
  }
}

function mobileFeatures(model, image) {
  const features = [];
  for (const [index, layer] of model.layers.entries()) {
    const shortcut = image;
    for (const step of layer.steps) {
      if (step.gate) {
        channelGate(model, step.gate, image);
      } else {
        image = conv(model, step.conv, image, step.stride, null, step.groups);
        if (step.activation === "relu") relu(image);
        if (step.activation === "hardswish") {
          for (let at = 0; at < image.data.length; at++) image.data[at] *= hardSigmoid(image.data[at]);
        }
      }
    }
    if (layer.residual) {
      for (let at = 0; at < image.data.length; at++) image.data[at] += shortcut.data[at];
    }
    if (model.featureLayers.includes(index)) {
      const values = spatialAverage(image);
      const norm = Math.max(1e-12, Math.hypot(...values));
      for (const value of values) features.push(value / norm);
    }
  }
  return features;
}

function mobileScores(model, features) {
  const logits = linear(model, "head", features);
  if (!model.selective) return logits;
  const known = softmax(linear(model, "reject", features))[1];
  const scores = Array.from(softmax(logits), (value) => value * known);
  scores.push(1 - known);
  return scores.map((value) => Math.log(Math.max(1e-12, value)));
}

function featureProfile(model) {
  return `mobilenet-v3:${model.size}:${model.featureLayers.join(",")}:pool4:v1`;
}

function maxPool(input) {
  const size = input.size / 2;
  const area = size ** 2;
  const sourceArea = input.size ** 2;
  const data = new Float32Array(input.channels * area);
  for (let channel = 0; channel < input.channels; channel++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = channel * sourceArea + 2 * y * input.size + 2 * x;
        data[channel * area + y * size + x] = Math.max(
          input.data[i], input.data[i + 1], input.data[i + input.size], input.data[i + input.size + 1],
        );
      }
    }
  }
  return { data, channels: input.channels, size };
}

function spatialAverage(input) {
  const block = input.size / 2;
  const output = new Float32Array(input.channels * 4);
  for (let channel = 0; channel < input.channels; channel++) {
    for (let y = 0; y < input.size; y++) {
      for (let x = 0; x < input.size; x++) {
        const i = (channel * input.size + y) * input.size + x;
        const j = channel * 4 + 2 * Math.floor(y / block) + Math.floor(x / block);
        output[j] += input.data[i] / (block * block);
      }
    }
  }
  return output;
}

function linear(model, name, input, rows = 1) {
  const weights = model.tensors.get(name + ".weight");
  const bias = model.tensors.get(name + ".bias").data;
  const [outputs, features] = weights.shape;
  const data = new Float32Array(rows * outputs);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < outputs; col++) {
      let accumulator = bias[col];
      for (let i = 0; i < features; i++) {
        accumulator += input[row * features + i] * weights.data[col * features + i];
      }
      data[row * outputs + col] = accumulator;
    }
  }
  return data;
}

function add(target, other) {
  for (let i = 0; i < target.length; i++) target[i] += other[i];
}

function cnn(model, image) {
  for (let i = 0; i < model.stages; i++) {
    image = maxPool(relu(conv(model, "stages." + i, image)));
  }
  return linear(model, "head", spatialAverage(image));
}

function resnet(model, image) {
  image = relu(conv(model, "stem", image, 2));
  for (const [i, stride] of model.strides.entries()) {
    const name = "blocks." + i;
    const hidden = relu(conv(model, name + ".conv1", image, stride));
    const residual = conv(model, name + ".conv2", hidden);
    const shortcut = model.tensors.has(name + ".skip.weight")
      ? conv(model, name + ".skip", image, stride)
      : image;
    add(residual.data, shortcut.data);
    image = relu(residual);
  }
  return linear(model, "head", spatialAverage(image));
}

function layerNorm(model, name, input, rows) {
  const weight = model.tensors.get(name + ".weight").data;
  const bias = model.tensors.get(name + ".bias").data;
  const width = weight.length;
  const output = new Float32Array(input.length);
  for (let row = 0; row < rows; row++) {
    const start = row * width;
    let mean = 0;
    for (let i = 0; i < width; i++) mean += input[start + i] / width;
    let variance = 0;
    for (let i = 0; i < width; i++) variance += (input[start + i] - mean) ** 2 / width;
    const scale = 1 / Math.sqrt(variance + 0.00001);
    for (let i = 0; i < width; i++) {
      output[start + i] = (input[start + i] - mean) * scale * weight[i] + bias[i];
    }
  }
  return output;
}

function softmax(data) {
  const max = Math.max(...data);
  let total = 0;
  for (let i = 0; i < data.length; i++) total += (data[i] = Math.exp(data[i] - max));
  for (let i = 0; i < data.length; i++) data[i] /= total;
  return data;
}

function attention(qkv, rows, width, heads) {
  const output = new Float32Array(rows * width);
  const span = width / heads;
  const scale = 1 / Math.sqrt(span);
  const scores = new Float32Array(rows);
  const stride = width * 3;
  for (let head = 0; head < heads; head++) {
    const offset = head * span;
    for (let i = 0; i < rows; i++) {
      const q = i * stride + offset;
      for (let j = 0; j < rows; j++) {
        const k = j * stride + offset + width;
        let dot = 0;
        for (let h = 0; h < span; h++) dot += qkv[q + h] * qkv[k + h];
        scores[j] = dot * scale;
      }
      softmax(scores);
      for (let j = 0; j < rows; j++) {
        const v = j * stride + offset + 2 * width;
        const o = i * width + offset;
        for (let h = 0; h < span; h++) output[o + h] += scores[j] * qkv[v + h];
      }
    }
  }
  return output;
}

function transformer(model, image) {
  const patches = conv(model, "patch", image, model.patch, 0);
  const area = patches.size ** 2;
  const width = patches.channels;
  const rows = area + 1;
  const tokens = new Float32Array(rows * width);
  tokens.set(model.tensors.get("token").data);
  for (let channel = 0; channel < width; channel++) {
    for (let i = 0; i < area; i++) {
      tokens[(i + 1) * width + channel] = patches.data[channel * area + i];
    }
  }
  add(tokens, model.tensors.get("position").data);
  for (let i = 0; i < model.layers; i++) {
    const name = "encoder.layers." + i;
    const norm1 = layerNorm(model, name + ".norm1", tokens, rows);
    const qkv = linear(model, name + ".self_attn.in_proj", norm1, rows);
    const attended = attention(qkv, rows, width, model.heads);
    add(tokens, linear(model, name + ".self_attn.out_proj", attended, rows));
    const norm2 = layerNorm(model, name + ".norm2", tokens, rows);
    const hidden = linear(model, name + ".linear1", norm2, rows);
    for (let j = 0; j < hidden.length; j++) {
      const x = hidden[j];
      hidden[j] = 0.5 * x * (1 + Math.tanh(0.79788456 * (x + 0.044715 * x ** 3)));
    }
    add(tokens, linear(model, name + ".linear2", hidden, rows));
  }
  const summary = layerNorm(model, "norm", tokens.subarray(0, width), 1);
  return linear(model, "head", summary);
}

function sceneScores(request, pixels) {
  const { architecture, frameId, sourceSize, review, id } = request;
  const held = Number.isInteger(frameId);
  const frame = held && sceneFrame?.id === frameId
    ? sceneFrame : { id: frameId, pixels, sourceSize, scores: new Map() };
  if (held) sceneFrame = frame;
  function single(name) {
    if (!frame.scores.has(name)) {
      const model = load(name);
      if (!frame.prepared) {
        frame.prepared = frame.sourceSize > model.size ? resizeFrame(frame.pixels, frame.sourceSize, model.size) : frame.pixels;
        frame.pixels = null;
      }
      frame.scores.set(name, Array.from(softmax(runners[name](model, imageTensor(model, frame.prepared)))));
    }
    return frame.scores.get(name);
  }
  if (architecture !== "review") return { scores: single(architecture) };
  const { cnnWeight, secondPassBelow } = review || {};
  if (!(cnnWeight > 0 && cnnWeight < 1 && secondPassBelow > 0 && secondPassBelow <= 1))
    throw new Error("Invalid scene review strategy");
  const primary = single("cnn");
  if (Math.max(...primary) >= secondPassBelow) return { scores: primary, method: "cnn" };
  self.postMessage({ id, architecture, phase: "review" });
  try {
    const secondary = single("transformer");
    const first = primary.indexOf(Math.max(...primary));
    const second = secondary.indexOf(Math.max(...secondary));
    return {
      scores: primary.map((score, index) => cnnWeight * score + (1 - cnnWeight) * secondary[index]),
      method: "review",
      disagreement: first === second ? null : [first, second],
    };
  } catch {
    return { scores: primary, method: "fallback" };
  }
}

self.addEventListener("message", ({ data: request }) => {
  const { id, architecture, pixels, sourceSize } = request;
  try {
    const rgba = new Uint8ClampedArray(pixels);
    if (architecture === "review" || sceneArchitectures.has(architecture)) {
      self.postMessage({ id, architecture, ...sceneScores(request, rgba) });
      return;
    }
    const model = load(architecture, request.bundle);
    const portrait = sourceSize === 320 && (architecture === "characters" || architecture === "custom-characters");
    const image = imageTensor(model, portrait ? resizeFrame(rgba, sourceSize, model.size) : rgba);
    const features = model.architecture === "mobilenet-v3" ? mobileFeatures(model, image) : null;
    const scores = softmax(features ? mobileScores(model, features) : runners[model.architecture](model, image));
    const message = { id, architecture, scores: Array.from(scores) };
    if (request.includeFeatures && features) {
      message.features = Float32Array.from(features);
      message.profile = featureProfile(model);
      self.postMessage(message, [message.features.buffer]);
    } else self.postMessage(message);
  } catch {
    self.postMessage({ id, architecture, error: true });
  }
});
