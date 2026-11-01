<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Steps that ask a model: a chat answer, an agent that uses tools, and
 * the knowledge searched for what fits.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Ai
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            Kind::of('ai.chat', Steps\AskAi::class, 'Ask AI', 'sparkles', 'Asks a model through one of your AI connections, and gives out its answer as text.', [
                ['name' => 'connection', 'label' => 'Connection', 'type' => 'connection', 'required' => true, 'services' => ['ai']],
                ['name' => 'model', 'label' => 'Model', 'type' => 'model', 'required' => false, 'help' => 'Left empty, the connection\'s usual one.'],
                ['name' => 'system', 'label' => 'Instructions', 'type' => 'template', 'required' => false, 'placeholder' => 'You sort support messages. Answer with one word.'],
                ['name' => 'prompt', 'label' => 'Ask', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.text }}'],
                ['name' => 'pictures', 'label' => 'With pictures', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'help' => 'Pictures in the Drive for the model to look at, by ref_id: one, or a few with commas between. The model has to be one that takes pictures.'],
                [
                    'name' => 'answer',
                    'label' => 'Answer as',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'text',
                    'options' => ['text' => 'Text', 'json' => 'JSON, read into json'],
                ],
                [
                    'name' => 'thinking',
                    'label' => 'Thinking',
                    'type' => 'choice',
                    'required' => false,
                    'default' => 'model',
                    'options' => ['model' => 'As the model does', 'off' => 'Off: answer straight away'],
                    'help' => 'Off is quicker with a model that thinks before it answers, which can take longer than a step may run. OpenRouter models only.',
                ],
            ]),
            Kind::of('ai.agent', Steps\AskAgent::class, 'Ask an agent', 'bot', 'Asks one of your agents -- its model, its instructions, what its knowledge base finds -- given a message and, in a chat, the conversation so far. Gives out text (and json when asked), and the version that answered.', [
                ['name' => 'agent', 'label' => 'Agent', 'type' => 'agent', 'required' => true],
                ['name' => 'message', 'label' => 'Message', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.text }}'],
                ['name' => 'room', 'label' => 'In the chat', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.room.ref }}', 'help' => 'A chat\'s ref_id: the agent reads its latest messages first. Left empty, the message alone.'],
                ['name' => 'version', 'label' => 'Version', 'type' => 'template', 'required' => false, 'placeholder' => 'latest', 'help' => 'A number, to keep to that version whatever is changed after; left empty, the latest.'],
                [
                    'name' => 'answer',
                    'label' => 'Answer as',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'text',
                    'options' => ['text' => 'Text', 'json' => 'JSON, read into json'],
                ],
            ]),
            [
                'type' => 'knowledge.search',
                'runs' => Steps\KnowledgeSearch::class,
                'version' => 1,
                'label' => 'Search knowledge',
                'group' => 'ai',
                'icon' => 'book-open-text',
                'description' => 'Finds the passages of a knowledge base -- notes, tables and Drive files read in advance -- nearest a question, best first. Gives out results (each title, url, text and score), found, and context: all of them as one text, for "Ask AI" to answer from.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'knowledge', 'label' => 'Knowledge base', 'type' => 'knowledge', 'required' => true],
                    ['name' => 'query', 'label' => 'Question', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.text }}'],
                    ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 5, 'help' => 'Passages, from 1 to 20.'],
                ],
            ],
        ];
    }
}
