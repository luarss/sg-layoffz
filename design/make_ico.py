import struct
import sys


def png_dimensions(data):
    width, height = struct.unpack(">II", data[16:24])
    return width, height


def build_ico(png_blobs):
    header = struct.pack("<HHH", 0, 1, len(png_blobs))
    offset = 6 + 16 * len(png_blobs)
    directory = b""
    for blob in png_blobs:
        width, height = png_dimensions(blob)
        directory += struct.pack(
            "<BBBBHHII",
            width % 256,
            height % 256,
            0,
            0,
            1,
            32,
            len(blob),
            offset,
        )
        offset += len(blob)
    return header + directory + b"".join(png_blobs)


def main():
    output_path, *input_paths = sys.argv[1:]
    blobs = []
    for path in input_paths:
        with open(path, "rb") as handle:
            blobs.append(handle.read())
    with open(output_path, "wb") as handle:
        handle.write(build_ico(blobs))


if __name__ == "__main__":
    main()
