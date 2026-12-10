internal import Foundation
internal import UIKit
internal import Vision

/// Apple Vision OCR with reading-order reconstruction by visual rows.
enum VisionReceiptOcr {
  static func recognize(fileURL: URL) throws -> OcrResult {
    let started = CFAbsoluteTimeGetCurrent()
    guard let image = UIImage(contentsOfFile: fileURL.path), let cgImage = image.cgImage else {
      throw RuntimeError("No se pudo abrir la imagen para OCR.")
    }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["es-ES", "en-US"]

    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
    try handler.perform([request])

    var lines: [OcrLine] = []
    for observation in request.results ?? [] {
      guard let candidate = observation.topCandidates(1).first else { continue }
      let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty { continue }
      let box = observation.boundingBox
      lines.append(
        OcrLine(
          text: text,
          confidence: Double(candidate.confidence),
          x: Double(box.origin.x),
          y: Double(1 - box.origin.y - box.height),
          width: Double(box.width),
          height: Double(box.height)
        )
      )
    }

    let ordered = order(lines)
    return OcrResult(
      text: ordered.map(\.text).joined(separator: "\n"),
      lines: ordered,
      durationMs: (CFAbsoluteTimeGetCurrent() - started) * 1000
    )
  }

  private static func order(_ lines: [OcrLine]) -> [OcrLine] {
    let sorted = lines.sorted { left, right in
      if abs(left.y - right.y) > 0.004 { return left.y < right.y }
      return left.x < right.x
    }
    guard !sorted.isEmpty else { return [] }

    let heights = sorted.map(\.height).filter { $0 > 0 }.sorted()
    let median = heights.isEmpty ? 0.01 : heights[heights.count / 2]
    let tolerance = max(median * 0.6, 0.008)

    // Incremental row-top average: the previous version recomputed it from
    // the whole row on every line, which is O(lines^2) for receipts that
    // collapse into a few rows.
    var rows: [[OcrLine]] = []
    var rowTopSum = 0.0
    var rowTopCount = 0
    for line in sorted {
      if rowTopCount > 0, !rows.isEmpty {
        let rowTop = rowTopSum / Double(rowTopCount)
        if abs(line.y - rowTop) <= tolerance {
          rows[rows.count - 1].append(line)
          rowTopSum += line.y
          rowTopCount += 1
          continue
        }
      }
      rows.append([line])
      rowTopSum = line.y
      rowTopCount = 1
    }

    return rows.flatMap { row in row.sorted { $0.x < $1.x } }
  }
}