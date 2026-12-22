// Reads back what pack() in tools/model-car.py wrote (the format is described there): the corners of one part of the car, as positions (int16) and
// normals (int8), three numbers each. No three.js, so the node tests read the model through it too.
export function unpack([corners, text]) {
  const s = atob(text);
  const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
  const names = new Int32Array(corners); // each corner's place among the new ones
  let at = 0;
  let made = 0;
  for (let i = 0; i < corners; i++) {
    let back = 0;
    let shift = 0;
    let b;
    do {
      b = bytes[at++];
      back |= (b & 127) << shift;
      shift += 7;
    } while (b > 127);
    names[i] = back ? made - back : made++;
  }
  const plane = (k) => at + k * made;
  const points = new Int16Array(made * 3);
  for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let i = 0; i < made; i++) {
      const step = bytes[plane(c * 2) + i] | (bytes[plane(c * 2 + 1) + i] << 8);
      v += (step >> 1) ^ -(step & 1);
      points[i * 3 + c] = v; // the array wraps it back into 16 bits
    }
  }
  const positions = new Int16Array(corners * 3);
  const normals = new Int8Array(corners * 3);
  for (let i = 0; i < corners; i++) {
    for (let c = 0; c < 3; c++) {
      positions[i * 3 + c] = points[names[i] * 3 + c];
      normals[i * 3 + c] = bytes[plane(6 + c) + names[i]];
    }
  }
  return { positions, normals };
}
