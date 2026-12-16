import UIKit

/// "Brak internetu": the first start without a network, before the game's service worker has a copy of it
/// (afterwards the game starts offline by itself). GameViewController loads the game again when the
/// network comes back, or on the button.
final class OfflineView: UIView {
    var onRetry: (() -> Void)?

    private let title = UILabel()
    private let body = UILabel()
    private let button = UIButton(type: .system)

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = GameViewController.background

        title.font = .systemFont(ofSize: 26, weight: .heavy)
        title.textColor = .white
        title.textAlignment = .center

        body.font = .systemFont(ofSize: 16)
        body.textColor = UIColor(white: 1, alpha: 0.8)
        body.textAlignment = .center
        body.numberOfLines = 0

        button.titleLabel?.font = .systemFont(ofSize: 17, weight: .bold)
        button.setTitleColor(.white, for: .normal)
        button.backgroundColor = UIColor(red: 0.80, green: 0.08, blue: 0.19, alpha: 1)
        button.layer.cornerRadius = 10
        button.contentEdgeInsets = UIEdgeInsets(top: 12, left: 28, bottom: 12, right: 28)
        button.addTarget(self, action: #selector(retry), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [title, body, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 18
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 520),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: safeAreaLayoutGuide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: safeAreaLayoutGuide.trailingAnchor, constant: -24),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    func show(polish: Bool) {
        title.text = polish ? "Brak internetu" : "No internet connection"
        body.text = polish
            ? "Pierwsze uruchomienie gry potrzebuje internetu. Gra wejdzie sama, gdy połączenie wróci. Potem zagrasz też bez sieci (poza grą online)."
            : "The game needs the internet the first time it starts. It will open by itself when the connection is back. After that you can play offline too (except online matches)."
        button.setTitle(polish ? "Spróbuj ponownie" : "Try again", for: .normal)
        isHidden = false
    }

    @objc private func retry() {
        onRetry?()
    }
}
