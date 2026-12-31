export const generateCenteredSpiralMatrix = (n: number): number[][] => {
    if (n % 2 === 0) throw new Error("Matrix size must be odd");

    const matrix: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
    const center = Math.floor(n / 2);

    let x = center;
    let y = center;
    let num = 1;

    matrix[y][x] = num++;

    let step = 1;
    const directions = [
        [1, 0],   // → right
        [0, 1],   // ↓ down
        [-1, 0],  // ← left
        [0, -1],  // ↑ up
    ];

    while (num <= n * n) {
        for (let d = 0; d < 4; d++) {
            const [dx, dy] = directions[d];

            for (let i = 0; i < step; i++) {
                x += dx;
                y += dy;
                if (x >= 0 && x < n && y >= 0 && y < n) {
                    matrix[y][x] = num++;
                }
            }

            if (d === 1 || d === 3) step++; // increase steps after vertical moves
        }
    }

    return matrix;
}
