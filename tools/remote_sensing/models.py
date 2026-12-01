"""Compact CNN, residual network, and vision Transformer for the UC Merced lab."""

import torch
from torch import nn
from torch.nn import functional as F

SIZE = 32
CNN_CHANNELS = (16, 32, 64)
RESNET_CHANNELS = (16, 16, 32, 32, 48, 48, 64)
RESNET_STRIDES = (1, 2, 1, 2, 1, 2)
PATCH_SIZE = 4
EMBED_DIM = 64
ATTENTION_HEADS = 4
ENCODER_LAYERS = 2


def conv_norm(inputs, outputs, kernel, stride=1):
    return nn.Sequential(
        nn.Conv2d(inputs, outputs, kernel, stride, kernel // 2, bias=False),
        nn.BatchNorm2d(outputs),
    )


class CNN(nn.Module):
    def __init__(self, classes):
        super().__init__()
        self.stages = nn.ModuleList(
            conv_norm(inputs, outputs, 3)
            for inputs, outputs in zip((3, *CNN_CHANNELS), CNN_CHANNELS)
        )
        self.head = nn.Linear(CNN_CHANNELS[-1] * 4, classes)

    def forward(self, image):
        for stage in self.stages:
            image = F.max_pool2d(F.relu(stage(image)), 2)
        features = F.adaptive_avg_pool2d(image, (2, 2)).flatten(1)
        return self.head(features)


class ResidualBlock(nn.Module):
    def __init__(self, inputs, outputs, stride):
        super().__init__()
        self.conv1 = conv_norm(inputs, outputs, 3, stride)
        self.conv2 = conv_norm(outputs, outputs, 3)
        self.skip = (conv_norm(inputs, outputs, 1, stride)
                     if stride != 1 or inputs != outputs else nn.Identity())

    def forward(self, image):
        return F.relu(self.conv2(F.relu(self.conv1(image))) + self.skip(image))


class ResNet(nn.Module):
    def __init__(self, classes):
        super().__init__()
        self.stem = conv_norm(3, RESNET_CHANNELS[0], 3, 2)
        self.blocks = nn.ModuleList(
            ResidualBlock(inputs, outputs, stride)
            for inputs, outputs, stride in zip(
                RESNET_CHANNELS, RESNET_CHANNELS[1:], RESNET_STRIDES,
            )
        )
        self.head = nn.Linear(RESNET_CHANNELS[-1] * 4, classes)

    def forward(self, image):
        image = F.relu(self.stem(image))
        for block in self.blocks:
            image = block(image)
        features = F.adaptive_avg_pool2d(image, (2, 2)).flatten(1)
        return self.head(features)


class VisionTransformer(nn.Module):
    def __init__(self, classes):
        super().__init__()
        tokens = (SIZE // PATCH_SIZE) ** 2 + 1
        self.patch = nn.Conv2d(3, EMBED_DIM, PATCH_SIZE, PATCH_SIZE)
        self.token = nn.Parameter(torch.zeros(1, 1, EMBED_DIM))
        self.position = nn.Parameter(torch.empty(1, tokens, EMBED_DIM))
        nn.init.trunc_normal_(self.position, std=0.02)
        layer = nn.TransformerEncoderLayer(
            EMBED_DIM, ATTENTION_HEADS, dim_feedforward=EMBED_DIM * 3,
            dropout=0.1, activation="gelu", batch_first=True, norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(layer, ENCODER_LAYERS, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(EMBED_DIM)
        self.head = nn.Linear(EMBED_DIM, classes)

    def forward(self, image):
        patches = self.patch(image).flatten(2).transpose(1, 2)
        tokens = torch.cat((self.token.expand(len(image), -1, -1), patches), dim=1)
        tokens = self.encoder(tokens + self.position)
        return self.head(self.norm(tokens[:, 0]))


MODELS = {"cnn": CNN, "resnet": ResNet, "transformer": VisionTransformer}
