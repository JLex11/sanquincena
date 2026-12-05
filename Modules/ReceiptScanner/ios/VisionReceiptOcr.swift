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

    var rows: [[OcrLine]] = []
    for line in sorted {
      if var row = rows.last {
        let rowTop = row.map(\.y).reduce(0, +) / Double(row.count)
        if abs(line.y - rowTop) <= tolerance {
          row.append(line)
          rows[rows.count - 1] = row
          continue
        }
      }
      rows.append([line])
    }

    return rows.flatMap { row in row.sorted { $0.x < $1.x } }
  }
}