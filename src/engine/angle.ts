// 度とラジアンの換算。掛ける順が違うと最後の桁が変わり、「ちょうど触れる角度」の判定がずれるので、ここだけで行う。

export const radians = (degrees: number): number => (degrees * Math.PI) / 180;
export const degrees = (radians: number): number => (radians * 180) / Math.PI;
